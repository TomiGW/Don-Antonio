import { createHash, randomUUID } from 'node:crypto'
import type { Db, Queryable } from '../../db/db.js'
import type { Config } from '../../config.js'
import { AppError, conflict, notFound } from '../../errors.js'
import { classifyRows } from '../../domain/classify.js'
import { normalizeKey } from '../../domain/normalize.js'
import { validateProductInput, type ProductInput } from '../../domain/validation.js'
import { ExcelError, parseProductsFile } from '../../excel/parse.js'
import { audit, isUniqueViolation } from '../common/audit.js'

const BATCH_TTL_MINUTES = 30
const LIST_CAP = 200

export const UNSUPPORTED_MSG = 'El formato del archivo no es compatible. Solo se admiten archivos Excel (.xlsx).'

export interface RowIssue { row: number; codigo: string | null; field?: string; code: string; message: string }
interface Item { row: number; input: ProductInput; matchedByName?: boolean }

const cap = <T>(a: T[]) => ({ list: a.slice(0, LIST_CAP), total: a.length, truncated: a.length > LIST_CAP })

function toAppError(e: unknown): never {
  if (e instanceof ExcelError) {
    if (e.code === 'NOT_XLSX') throw new AppError(415, 'UNSUPPORTED_FILE', UNSUPPORTED_MSG)
    throw new AppError(422, e.code, e.message)
  }
  throw e
}

export async function dryRun(db: Db, actor: string, buffer: Buffer, config: Pick<Config, 'importMaxRows'>) {
  const sha = createHash('sha256').update(buffer).digest('hex')
  let parsed
  try { parsed = await parseProductsFile(buffer, { maxRows: config.importMaxRows }) } catch (e) { toAppError(e) }

  const errors: RowIssue[] = []
  const warnings: RowIssue[] = []
  const items: Item[] = []

  // 1) Validación fila por fila (formato de cada dato).
  for (const { row, raw } of parsed.rows) {
    const r = validateProductInput(raw)
    const rawCode = typeof raw.codigo === 'string' ? raw.codigo.trim().toUpperCase() : raw.codigo == null ? null : String(raw.codigo)
    if (r.ok) items.push({ row, input: r.value })
    else for (const e of r.errors) errors.push({ row, codigo: rawCode, field: e.field, code: e.code, message: e.message })
  }

  // 2) Filas sin código: si el producto (nombre+marca, no oferta) ya existe se asocia a su código del sistema.
  const blank = items.filter((i) => !i.input.codigo && !i.input.es_oferta)
  if (blank.length) {
    const m = await db.query<{ code: string; n: string; b: string }>(
      `SELECT p.code, t.n, t.b FROM products p
       JOIN unnest($1::text[], $2::text[]) AS t(n, b) ON p.name_key = t.n AND p.brand_key = t.b
       WHERE p.deleted_at IS NULL AND NOT p.is_offer`,
      [blank.map((i) => normalizeKey(i.input.nombre)), blank.map((i) => normalizeKey(i.input.marca))])
    const byName = new Map(m.rows.map((r) => [`${r.n}\u0000${r.b}`, r.code]))
    for (const i of blank) {
      const code = byName.get(`${normalizeKey(i.input.nombre)}\u0000${normalizeKey(i.input.marca)}`)
      if (code) { i.input.codigo = code; i.matchedByName = true }
    }
  }
  const generated = items.filter((i) => !i.input.codigo)

  // 3) Códigos repetidos en el archivo / existentes en el sistema (solo filas con código).
  const coded = items.filter((i) => i.input.codigo)
  const codeRows = coded.map((i) => ({ row: i.row, codigo: i.input.codigo! }))
  const found = await db.query<{ code: string; name: string; deleted: boolean }>(
    'SELECT code, name, deleted_at IS NOT NULL AS deleted FROM products WHERE code = ANY($1::text[])', [codeRows.map((r) => r.codigo)])
  const infoByCode = new Map(found.rows.map((r) => [r.code, r]))
  const cls = classifyRows(codeRows, new Set(infoByCode.keys()))
  const dupRows = new Set<number>()
  for (const d of cls.duplicates) {
    for (const row of d.rows) {
      dupRows.add(row)
      errors.push({ row, codigo: d.codigo, code: 'DUPLICATE_CODE_IN_FILE', message: `El código '${d.codigo}' está repetido en el archivo (filas ${d.rows.join(', ')}).` })
    }
  }
  const byRow = new Map(items.map((i) => [i.row, i]))
  for (const e of cls.existing) {
    const item = byRow.get(e.row)!
    const q = item.input.cantidad
    const what = `se actualizarán sus datos${q > 0 ? ` y se sumarán ${q} unidades al stock` : ''}`
    const prod = infoByCode.get(e.codigo)!
    warnings.push(
      prod.deleted
        ? { row: e.row, codigo: e.codigo, code: 'REACTIVATED_CODE', message: `El código '${e.codigo}' corresponde a un producto eliminado: se reactivará con los datos del archivo.` }
        : item.matchedByName
          ? { row: e.row, codigo: e.codigo, code: 'MATCHED_BY_NAME',
              message: `El producto '${item.input.nombre}' (${item.input.marca}) ya existe en el sistema con el código '${e.codigo}': se modificará dicho producto (${what}).` }
          : { row: e.row, codigo: e.codigo, code: 'EXISTING_CODE',
              message: `El código '${e.codigo}' corresponde al producto '${prod.name}' del sistema: se modificará dicho producto (${what}).` })
  }

  // 4) Unicidad nombre+marca (salvo ofertas): dentro del archivo y contra otros productos del sistema.
  const named = items.filter((i) => !dupRows.has(i.row) && !i.input.es_oferta)
  const keyOf = (i: Item) => `${normalizeKey(i.input.nombre)}\u0000${normalizeKey(i.input.marca)}`
  const groups = new Map<string, Item[]>()
  for (const i of named) groups.set(keyOf(i), [...(groups.get(keyOf(i)) ?? []), i])
  for (const g of groups.values()) {
    if (g.length < 2) continue
    for (const i of g) errors.push({ row: i.row, codigo: i.input.codigo, code: 'DUPLICATE_PRODUCT_IN_FILE',
      message: `El producto '${i.input.nombre}' (${i.input.marca}) está repetido en el archivo (filas ${g.map((x) => x.row).join(', ')}).` })
  }
  if (named.length) {
    const clash = await db.query<{ code: string; n: string; b: string }>(
      `SELECT p.code, t.n, t.b FROM products p
       JOIN unnest($1::text[], $2::text[]) AS t(n, b) ON p.name_key = t.n AND p.brand_key = t.b
       WHERE p.deleted_at IS NULL AND NOT p.is_offer`,
      [named.map((i) => normalizeKey(i.input.nombre)), named.map((i) => normalizeKey(i.input.marca))])
    for (const c of clash.rows) {
      for (const i of groups.get(`${c.n}\u0000${c.b}`) ?? []) {
        if (i.input.codigo !== c.code && groups.get(keyOf(i))!.length === 1) {
          errors.push({ row: i.row, codigo: i.input.codigo, code: 'DUPLICATE_PRODUCT',
            message: `Ya existe otro producto con el nombre '${i.input.nombre}' y la marca '${i.input.marca}' (código ${c.code}).` })
        }
      }
    }
  }

  errors.sort((a, b) => a.row - b.row)
  warnings.sort((a, b) => a.row - b.row)
  const clean = items.filter((i) => !dupRows.has(i.row))
  const summary = {
    totalRows: parsed.rows.length,
    newProducts: cls.created.length + generated.length,
    existingProducts: cls.existing.length,
    codesToGenerate: generated.length,
    errorRows: new Set(errors.map((e) => e.row)).size,
    unitsToAdd: clean.reduce((s, i) => s + i.input.cantidad, 0),
  }
  const canContinue = errors.length === 0

  let batchId: string | null = null
  if (canContinue) {
    batchId = randomUUID()
    await db.query(`UPDATE import_batches SET status='expired', payload='[]'::jsonb WHERE status='pending' AND expires_at < now()`)
    await db.query(`DELETE FROM import_batches WHERE status <> 'committed' AND created_at < now() - interval '7 days'`)
    await db.query(
      `INSERT INTO import_batches (id, file_sha256, payload, report, expires_at)
       VALUES ($1, $2, $3::jsonb, $4::jsonb, now() + ($5 || ' minutes')::interval)`,
      [batchId, sha, JSON.stringify(items), JSON.stringify(summary), String(BATCH_TTL_MINUTES)])
  }
  await audit(db, actor, 'import.dry_run', { sha256: sha, ...summary, canContinue })

  const e = cap(errors), w = cap(warnings)
  return {
    batchId, canContinue, summary,
    errors: e.list, totalErrors: e.total, errorsTruncated: e.truncated,
    warnings: w.list, totalWarnings: w.total, warningsTruncated: w.truncated,
  }
}

const DATA_CHANGED = 'Los datos del sistema cambiaron mientras se validaba el archivo. Volvé a procesar el archivo.'

async function failBatchLookup(q: Queryable, id: string): Promise<never> {
  const r = await q.query<{ status: string; past: boolean }>('SELECT status, expires_at < now() AS past FROM import_batches WHERE id=$1', [id])
  const b = r.rows[0]
  if (!b) throw notFound('La carga indicada no existe.')
  if (b.status === 'committed') throw conflict('ALREADY_COMMITTED', 'Esta carga ya fue confirmada.')
  if (b.status === 'cancelled') throw conflict('BATCH_CANCELLED', 'Esta carga fue cancelada.')
  throw new AppError(410, 'BATCH_EXPIRED', 'La carga venció. Volvé a procesar el archivo.')
}

export async function commitBatch(db: Db, actor: string, id: string) {
  try {
    return await db.tx(async (q) => {
      // Transición atómica pending → committed: garantiza idempotencia y exclusión entre commits simultáneos.
      const upd = await q.query<{ payload: Item[]; file_sha256: string }>(
        `UPDATE import_batches SET status='committed' WHERE id=$1 AND status='pending' AND expires_at > now()
         RETURNING payload, file_sha256`, [id])
      if (!upd.rows[0]) return failBatchLookup(q, id)
      const items = upd.rows[0].payload

      // Filas sin código (productos nuevos): se les asigna un código libre de la secuencia.
      const blanks = items.filter((i) => !i.input.codigo)
      if (blanks.length) {
        const gen = await freshCodes(q, blanks.length, new Set(items.map((i) => i.input.codigo).filter((c): c is string => !!c)))
        blanks.forEach((i, k) => { i.input.codigo = gen[k]! })
      }

      // Se reclasifica con el estado ACTUAL de la DB (no con el del dry-run).
      const have = await q.query<{ code: string }>('SELECT code FROM products WHERE code = ANY($1::text[]) FOR UPDATE', [items.map((i) => i.input.codigo)])
      const existing = new Set(have.rows.map((r) => r.code))
      const news = items.filter((i) => !existing.has(i.input.codigo!)).map((i) => i.input)
      const upds = items.filter((i) => existing.has(i.input.codigo!)).map((i) => i.input)

      if (news.length) await q.query(INSERT_SQL, cols(news))
      if (upds.length) await q.query(UPDATE_SQL, cols(upds))

      const withStock = items.map((i) => i.input).filter((p) => p.cantidad > 0)
      if (withStock.length) {
        const names = [...new Map(withStock.filter((p) => p.distribuidor).map((p) => [normalizeKey(p.distribuidor!), p.distribuidor!])).entries()]
        if (names.length) {
          await q.query(`INSERT INTO distributors (name, name_key) SELECT n, k FROM unnest($1::text[], $2::text[]) AS t(n, k)
                         ON CONFLICT (name_key) DO NOTHING`, [names.map((n) => n[1]), names.map((n) => n[0])])
        }
        await q.query(
          `INSERT INTO stock_entries (product_id, distributor_id, delta, unit_cost, source, import_batch_id)
           SELECT p.id, d.id, t.qty, t.cost::numeric, 'import', $5::uuid
           FROM unnest($1::text[], $2::int[], $3::text[], $4::text[]) AS t(code, qty, cost, dkey)
           JOIN products p ON p.code = t.code
           LEFT JOIN distributors d ON d.name_key = t.dkey`,
          [withStock.map((p) => p.codigo), withStock.map((p) => p.cantidad), withStock.map((p) => p.precio_costo),
           withStock.map((p) => (p.distribuidor ? normalizeKey(p.distribuidor) : null)), id])
      }

      const result = { batchId: id, created: news.length, updated: upds.length, stockAdded: withStock.reduce((s, p) => s + p.cantidad, 0) }
      await audit(q, actor, 'import.commit', { ...result, sha256: upd.rows[0].file_sha256 })
      return result
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict('DATA_CHANGED', DATA_CHANGED)
    throw e
  }
}

/** Toma `n` códigos P-###### de la secuencia que no estén usados en la DB ni reservados por el archivo. */
async function freshCodes(q: Queryable, n: number, reserved: Set<string>): Promise<string[]> {
  const out: string[] = []
  while (out.length < n) {
    const r = await q.query<{ c: string }>(`SELECT 'P-' || lpad(nextval('product_code_seq')::text, 6, '0') AS c FROM generate_series(1, $1::int)`, [n - out.length])
    const cand = r.rows.map((x) => x.c).filter((c) => !reserved.has(c))
    const used = new Set((await q.query<{ code: string }>('SELECT code FROM products WHERE code = ANY($1::text[])', [cand])).rows.map((x) => x.code))
    out.push(...cand.filter((c) => !used.has(c)))
  }
  return out
}

export async function cancelBatch(db: Db, actor: string, id: string) {
  const r = await db.query(`UPDATE import_batches SET status='cancelled', payload='[]'::jsonb WHERE id=$1 AND status='pending' RETURNING id`, [id])
  if (r.rows[0]) { await audit(db, actor, 'import.cancel', { batchId: id }); return }
  const s = await db.query('SELECT 1 FROM import_batches WHERE id=$1', [id])
  if (!s.rows[0]) throw notFound('La carga indicada no existe.')
  throw conflict('BATCH_NOT_PENDING', 'La carga ya no se puede cancelar.')
}

/** Columnas como arrays paralelos para INSERT/UPDATE masivo vía UNNEST (una sola query, parametrizada). */
function cols(ps: ProductInput[]) {
  return [
    ps.map((p) => p.codigo), ps.map((p) => p.nombre), ps.map((p) => p.marca),
    ps.map((p) => normalizeKey(p.nombre)), ps.map((p) => normalizeKey(p.marca)), ps.map((p) => p.tipo),
    ps.map((p) => p.precio), ps.map((p) => p.precio_100g), ps.map((p) => p.precio_250g), ps.map((p) => p.precio_costo),
    ps.map((p) => p.cantidad), ps.map((p) => p.es_oferta),
  ]
}
const UNNEST = `unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[],
                       $10::text[], $11::int[], $12::bool[]) AS t(code, name, brand, nk, bk, kind, pu, p1, p2, cost, qty, offer)`
const INSERT_SQL = `
  INSERT INTO products (code, name, brand, name_key, brand_key, kind, price_unit, price_100g, price_250g, cost_price, stock, is_offer, last_entry_at)
  SELECT t.code, t.name, t.brand, t.nk, t.bk, t.kind::product_kind, t.pu::numeric, t.p1::numeric, t.p2::numeric, t.cost::numeric,
         t.qty, t.offer, CASE WHEN t.qty > 0 THEN now() END
  FROM ${UNNEST}`
const UPDATE_SQL = `
  UPDATE products p SET name = t.name, brand = t.brand, name_key = t.nk, brand_key = t.bk, kind = t.kind::product_kind,
         price_unit = t.pu::numeric, price_100g = t.p1::numeric, price_250g = t.p2::numeric, cost_price = t.cost::numeric,
         is_offer = t.offer, stock = p.stock + t.qty,
         last_entry_at = CASE WHEN t.qty > 0 THEN now() ELSE p.last_entry_at END, deleted_at = NULL, updated_at = now()
  FROM ${UNNEST} WHERE p.code = t.code`
