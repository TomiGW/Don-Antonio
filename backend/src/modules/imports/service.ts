/**
 * Carga masiva de productos por Excel, en dos pasos:
 *
 *  1. `dryRun`: lee y valida el archivo SIN escribir productos. Informa errores (bloquean) y avisos
 *     (se puede continuar). Si no hay errores guarda un "lote" pendiente (`import_batches`) con las
 *     filas ya validadas y devuelve su `batchId`.
 *  2. `commitBatch`: aplica el lote en una sola transacción, sin releer el archivo.
 *     Es idempotente y reclasifica contra el estado ACTUAL de la base (409 `DATA_CHANGED` si cambió).
 *
 * Reglas de negocio y formato del archivo: `docs/carga-productos.md`.
 */
import { createHash, randomUUID } from 'node:crypto'
import type { Db, Queryable } from '../../db/db.js'
import { isUniqueViolation } from '../../db/errors.js'
import type { Config } from '../../config.js'
import { AppError, conflict, notFound } from '../../errors.js'
import { classifyRows, type Classification } from '../../domain/classify.js'
import { findCategory, indexCategories, parseKind, priceShape, type CategoryIndex } from '../../domain/categories.js'
import { normalizeKey } from '../../domain/normalize.js'
import { validateProductInput, type ProductInput } from '../../domain/validation.js'
import { ExcelError, parseProductsFile, type ParsedRow } from '../../excel/parse.js'
import { audit } from '../common/audit.js'
import { listCategories } from '../categories/repo.js'

const BATCH_TTL_MINUTES = 30
/** Máximo de errores/avisos que se devuelven en la respuesta (el total real va aparte). */
const REPORT_LIST_CAP = 200

export const UNSUPPORTED_FILE_MSG = 'El formato del archivo no es compatible. Solo se admiten archivos Excel (.xlsx).'
const DATA_CHANGED_MSG = 'Los datos del sistema cambiaron mientras se validaba el archivo. Volvé a procesar el archivo.'

/** Error o aviso asociado a una fila del Excel (`row` es el número de fila en la planilla). */
export interface RowIssue { row: number; codigo: string | null; field?: string; code: string; message: string }

/** Fila ya validada; es lo que se guarda en el lote (`payload`) y se aplica en el commit. */
interface ImportItem { row: number; input: ProductInput; matchedByName?: boolean }

const capList = <T>(list: T[]) => ({ list: list.slice(0, REPORT_LIST_CAP), total: list.length, truncated: list.length > REPORT_LIST_CAP })

/** Clave de comparación nombre+marca (sin tildes/mayúsculas), igual a la de los índices de la base. */
const nameBrandKey = (nameKey: string, brandKey: string) => `${nameKey}\u0000${brandKey}`
const itemNameBrandKey = (i: ImportItem) => nameBrandKey(normalizeKey(i.input.nombre), normalizeKey(i.input.marca))

/** Traduce los errores del lector de Excel a errores HTTP. */
function throwAsAppError(e: unknown): never {
  if (e instanceof ExcelError) {
    if (e.code === 'NOT_XLSX') throw new AppError(415, 'UNSUPPORTED_FILE', UNSUPPORTED_FILE_MSG)
    throw new AppError(422, e.code, e.message)
  }
  throw e
}

// ───────────────────────────── Paso 1: dry-run ─────────────────────────────

/**
 * Según el tipo y la categoría, se descartan los precios que no corresponden (si se cargaron por error):
 * pesable de Fiambres (por tramos) → se ignora `precio`; cualquier otro (unitario, o pesable por kilo) → se ignoran
 * `precio_100g` y `precio_250g`. Si el tipo o la categoría son inválidos no se descarta nada: la fila falla igual por eso.
 */
function dropIrrelevantPrices(raw: Record<string, unknown>, categories: CategoryIndex) {
  const shape = priceShape(parseKind(raw.tipo), findCategory(categories, raw.categoria))
  if (shape === 'tiers') raw.precio = null
  else if (shape === 'single') { raw.precio_100g = null; raw.precio_250g = null }
}

/** 1) Valida el formato de cada dato, fila por fila. */
function validateRows(rows: ParsedRow[], categories: CategoryIndex): { items: ImportItem[]; errors: RowIssue[] } {
  const items: ImportItem[] = []
  const errors: RowIssue[] = []
  for (const { row, raw } of rows) {
    dropIrrelevantPrices(raw, categories)
    const result = validateProductInput(raw, categories)
    if (result.ok) { items.push({ row, input: result.value }); continue }
    const rawCode = typeof raw.codigo === 'string' ? raw.codigo.trim().toUpperCase() : raw.codigo == null ? null : String(raw.codigo)
    for (const e of result.errors) errors.push({ row, codigo: rawCode, field: e.field, code: e.code, message: e.message })
  }
  return { items, errors }
}

/**
 * Aviso (no bloquea) para los pesables por tramos cuyo precio llevando 250 gr o más supera al común.
 * Solo esos productos llegan validados con `precio_100g` y `precio_250g`.
 */
function checkTierPrices(items: ImportItem[]): RowIssue[] {
  return items
    .filter(({ input }) => input.precio_100g !== null && input.precio_250g !== null && Number(input.precio_250g) > Number(input.precio_100g))
    .map(({ row, input }) => ({
      row, codigo: input.codigo, field: 'precio_250g', code: 'TIER_PRICE_HIGHER',
      message: `En '${input.nombre}' (${input.marca}) el precio llevando 250 gr o más es mayor que el común. Revisá que los dos sean por 100 gr.`,
    }))
}

/** Productos activos y no-oferta cuyo nombre+marca coinciden con alguno de los dados. */
async function findByNameBrand(db: Db, inputs: ProductInput[]) {
  const result = await db.query<{ code: string; n: string; b: string }>(
    `SELECT p.code, t.n, t.b FROM products p
     JOIN unnest($1::text[], $2::text[]) AS t(n, b) ON p.name_key = t.n AND p.brand_key = t.b
     WHERE p.deleted_at IS NULL AND NOT p.is_offer`,
    [inputs.map((p) => normalizeKey(p.nombre)), inputs.map((p) => normalizeKey(p.marca))])
  return result.rows
}

/** 2) Filas sin código: si nombre+marca (no oferta) ya existe, se les asigna el código de ese producto. */
async function matchBlankCodesByName(db: Db, items: ImportItem[]): Promise<void> {
  const withoutCode = items.filter((i) => !i.input.codigo && !i.input.es_oferta)
  if (withoutCode.length === 0) return
  const matches = await findByNameBrand(db, withoutCode.map((i) => i.input))
  const codeByKey = new Map(matches.map((m) => [nameBrandKey(m.n, m.b), m.code]))
  for (const item of withoutCode) {
    const code = codeByKey.get(itemNameBrandKey(item))
    if (code) { item.input.codigo = code; item.matchedByName = true }
  }
}

/** 3) Códigos repetidos en el archivo (error) y códigos que ya existen en el sistema (aviso). Solo filas con código. */
async function checkCodes(db: Db, items: ImportItem[]) {
  const codedRows = items.filter((i) => i.input.codigo).map((i) => ({ row: i.row, codigo: i.input.codigo! }))
  const found = await db.query<{ code: string; name: string; deleted: boolean }>(
    'SELECT code, name, deleted_at IS NOT NULL AS deleted FROM products WHERE code = ANY($1::text[])', [codedRows.map((r) => r.codigo)])
  const productByCode = new Map(found.rows.map((r) => [r.code, r]))
  const classification = classifyRows(codedRows, new Set(productByCode.keys()))

  const errors: RowIssue[] = []
  const duplicateRows = new Set<number>()
  for (const dup of classification.duplicates) {
    for (const row of dup.rows) {
      duplicateRows.add(row)
      errors.push({ row, codigo: dup.codigo, code: 'DUPLICATE_CODE_IN_FILE', message: `El código '${dup.codigo}' está repetido en el archivo (filas ${dup.rows.join(', ')}).` })
    }
  }

  const itemByRow = new Map(items.map((i) => [i.row, i]))
  const warnings: RowIssue[] = classification.existing.map(({ row, codigo }) => {
    const item = itemByRow.get(row)!
    const product = productByCode.get(codigo)!
    const qty = item.input.cantidad
    const effect = `se actualizarán sus datos${qty > 0 ? ` y se sumarán ${qty} unidades al stock` : ''}`
    if (product.deleted) {
      return { row, codigo, code: 'REACTIVATED_CODE', message: `El código '${codigo}' corresponde a un producto eliminado: se reactivará con los datos del archivo.` }
    }
    if (item.matchedByName) {
      return { row, codigo, code: 'MATCHED_BY_NAME', message: `El producto '${item.input.nombre}' (${item.input.marca}) ya existe en el sistema con el código '${codigo}': se modificará dicho producto (${effect}).` }
    }
    return { row, codigo, code: 'EXISTING_CODE', message: `El código '${codigo}' corresponde al producto '${product.name}' del sistema: se modificará dicho producto (${effect}).` }
  })
  return { errors, warnings, duplicateRows, classification }
}

/** 4) Unicidad nombre+marca (salvo ofertas): repetidos dentro del archivo, o que ya pertenecen a otro producto del sistema. */
async function checkNameBrandUniqueness(db: Db, items: ImportItem[], duplicateCodeRows: Set<number>): Promise<RowIssue[]> {
  const errors: RowIssue[] = []
  const candidates = items.filter((i) => !duplicateCodeRows.has(i.row) && !i.input.es_oferta)

  const groups = new Map<string, ImportItem[]>()
  for (const item of candidates) groups.set(itemNameBrandKey(item), [...(groups.get(itemNameBrandKey(item)) ?? []), item])
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const rows = group.map((x) => x.row).join(', ')
    for (const item of group) {
      errors.push({ row: item.row, codigo: item.input.codigo, code: 'DUPLICATE_PRODUCT_IN_FILE', message: `El producto '${item.input.nombre}' (${item.input.marca}) está repetido en el archivo (filas ${rows}).` })
    }
  }

  if (candidates.length === 0) return errors
  const inSystem = await findByNameBrand(db, candidates.map((i) => i.input))
  for (const existing of inSystem) {
    for (const item of groups.get(nameBrandKey(existing.n, existing.b)) ?? []) {
      const belongsToAnotherProduct = item.input.codigo !== existing.code
      const notRepeatedInFile = groups.get(itemNameBrandKey(item))!.length === 1
      if (belongsToAnotherProduct && notRepeatedInFile) {
        errors.push({ row: item.row, codigo: item.input.codigo, code: 'DUPLICATE_PRODUCT', message: `Ya existe otro producto con el nombre '${item.input.nombre}' y la marca '${item.input.marca}' (código ${existing.code}).` })
      }
    }
  }
  return errors
}

interface DryRunSummary {
  totalRows: number
  newProducts: number
  existingProducts: number
  codesToGenerate: number
  errorRows: number
  unitsToAdd: number
}

function summarize(totalRows: number, items: ImportItem[], errors: RowIssue[], classification: Classification, duplicateRows: Set<number>): DryRunSummary {
  const codesToGenerate = items.filter((i) => !i.input.codigo).length
  const validItems = items.filter((i) => !duplicateRows.has(i.row))
  return {
    totalRows,
    newProducts: classification.created.length + codesToGenerate,
    existingProducts: classification.existing.length,
    codesToGenerate,
    errorRows: new Set(errors.map((e) => e.row)).size,
    unitsToAdd: validItems.reduce((sum, i) => sum + i.input.cantidad, 0),
  }
}

/** Guarda el lote pendiente (vence en 30 min) y limpia lotes viejos. Devuelve su id. */
async function savePendingBatch(db: Db, items: ImportItem[], summary: DryRunSummary, fileSha256: string): Promise<string> {
  const batchId = randomUUID()
  await db.query(`UPDATE import_batches SET status='expired', payload='[]'::jsonb WHERE status='pending' AND expires_at < now()`)
  await db.query(`DELETE FROM import_batches WHERE status <> 'committed' AND created_at < now() - interval '7 days'`)
  await db.query(
    `INSERT INTO import_batches (id, file_sha256, payload, report, expires_at)
     VALUES ($1, $2, $3::jsonb, $4::jsonb, now() + ($5 || ' minutes')::interval)`,
    [batchId, fileSha256, JSON.stringify(items), JSON.stringify(summary), String(BATCH_TTL_MINUTES)])
  return batchId
}

/** Valida el archivo y devuelve el informe. Solo crea un lote (`batchId`) si no hay errores. */
export async function dryRun(db: Db, actor: string, buffer: Buffer, config: Pick<Config, 'importMaxRows'>) {
  const fileSha256 = createHash('sha256').update(buffer).digest('hex')
  let parsed: { rows: ParsedRow[] }
  try { parsed = await parseProductsFile(buffer, { maxRows: config.importMaxRows }) } catch (e) { throwAsAppError(e) }

  const { items, errors: formatErrors } = validateRows(parsed.rows, indexCategories(await listCategories(db)))
  await matchBlankCodesByName(db, items)
  const codes = await checkCodes(db, items)
  const nameErrors = await checkNameBrandUniqueness(db, items, codes.duplicateRows)

  const errors = [...formatErrors, ...codes.errors, ...nameErrors].sort((a, b) => a.row - b.row)
  // Los avisos de precio van primero para que el recorte a `REPORT_LIST_CAP` no los oculte.
  const warnings = [...checkTierPrices(items), ...codes.warnings.sort((a, b) => a.row - b.row)]
  const summary = summarize(parsed.rows.length, items, errors, codes.classification, codes.duplicateRows)
  const canContinue = errors.length === 0

  const batchId = canContinue ? await savePendingBatch(db, items, summary, fileSha256) : null
  await audit(db, actor, 'import.dry_run', { sha256: fileSha256, ...summary, canContinue })

  const errorsReport = capList(errors), warningsReport = capList(warnings)
  return {
    batchId, canContinue, summary,
    errors: errorsReport.list, totalErrors: errorsReport.total, errorsTruncated: errorsReport.truncated,
    warnings: warningsReport.list, totalWarnings: warningsReport.total, warningsTruncated: warningsReport.truncated,
  }
}

// ───────────────────────────── Paso 2: commit / cancelar ─────────────────────────────

/** El lote no está pendiente: explica por qué (no existe, ya confirmado, cancelado o vencido). */
async function throwWhyBatchNotPending(q: Queryable, id: string): Promise<never> {
  const r = await q.query<{ status: string }>('SELECT status FROM import_batches WHERE id=$1', [id])
  const batch = r.rows[0]
  if (!batch) throw notFound('La carga indicada no existe.')
  if (batch.status === 'committed') throw conflict('ALREADY_COMMITTED', 'Esta carga ya fue confirmada.')
  if (batch.status === 'cancelled') throw conflict('BATCH_CANCELLED', 'Esta carga fue cancelada.')
  throw new AppError(410, 'BATCH_EXPIRED', 'La carga venció. Volvé a procesar el archivo.')
}

/** Toma `n` códigos P-###### de la secuencia que no estén usados en la base ni reservados por el archivo. */
async function generateFreeCodes(q: Queryable, n: number, reserved: Set<string>): Promise<string[]> {
  const codes: string[] = []
  while (codes.length < n) {
    const r = await q.query<{ c: string }>(`SELECT 'P-' || lpad(nextval('product_code_seq')::text, 6, '0') AS c FROM generate_series(1, $1::int)`, [n - codes.length])
    const candidates = r.rows.map((x) => x.c).filter((c) => !reserved.has(c))
    const used = await q.query<{ code: string }>('SELECT code FROM products WHERE code = ANY($1::text[])', [candidates])
    const usedSet = new Set(used.rows.map((x) => x.code))
    codes.push(...candidates.filter((c) => !usedSet.has(c)))
  }
  return codes
}

/** Registra los ingresos de stock del lote (uno por fila con cantidad > 0), creando los distribuidores que falten. */
async function insertImportStockEntries(q: Queryable, products: ProductInput[], batchId: string): Promise<void> {
  const distributors = new Map(products.filter((p) => p.distribuidor).map((p) => [normalizeKey(p.distribuidor!), p.distribuidor!]))
  if (distributors.size) {
    await q.query(
      `INSERT INTO distributors (name, name_key) SELECT n, k FROM unnest($1::text[], $2::text[]) AS t(n, k)
       ON CONFLICT (name_key) DO NOTHING`,
      [[...distributors.values()], [...distributors.keys()]])
  }
  await q.query(
    `INSERT INTO stock_entries (product_id, distributor_id, delta, unit_cost, source, import_batch_id)
     SELECT p.id, d.id, t.qty, p.cost_price, 'import', $4::uuid
     FROM unnest($1::text[], $2::int[], $3::text[]) AS t(code, qty, dkey)
     JOIN products p ON p.code = t.code
     LEFT JOIN distributors d ON d.name_key = t.dkey`,
    [products.map((p) => p.codigo), products.map((p) => p.cantidad),
     products.map((p) => (p.distribuidor ? normalizeKey(p.distribuidor) : null)), batchId])
}

/** Aplica un lote validado: crea los productos nuevos, actualiza los existentes (y suma stock) y registra los ingresos. */
export async function commitBatch(db: Db, actor: string, batchId: string) {
  try {
    return await db.tx(async (q) => {
      // Transición atómica pending → committed: garantiza idempotencia y exclusión entre commits simultáneos.
      const claimed = await q.query<{ payload: ImportItem[]; file_sha256: string }>(
        `UPDATE import_batches SET status='committed' WHERE id=$1 AND status='pending' AND expires_at > now()
         RETURNING payload, file_sha256`, [batchId])
      if (!claimed.rows[0]) return throwWhyBatchNotPending(q, batchId)
      const items = claimed.rows[0].payload

      // Filas sin código (productos nuevos): se les asigna un código libre de la secuencia.
      const withoutCode = items.filter((i) => !i.input.codigo)
      if (withoutCode.length) {
        const taken = new Set(items.map((i) => i.input.codigo).filter((c): c is string => !!c))
        const generated = await generateFreeCodes(q, withoutCode.length, taken)
        withoutCode.forEach((item, k) => { item.input.codigo = generated[k]! })
      }

      // Se reclasifica con el estado ACTUAL de la base (no con el del dry-run).
      const inDb = await q.query<{ code: string }>('SELECT code FROM products WHERE code = ANY($1::text[]) FOR UPDATE', [items.map((i) => i.input.codigo)])
      const existingCodes = new Set(inDb.rows.map((r) => r.code))
      const toCreate = items.filter((i) => !existingCodes.has(i.input.codigo!)).map((i) => i.input)
      const toUpdate = items.filter((i) => existingCodes.has(i.input.codigo!)).map((i) => i.input)

      if (toCreate.length) await q.query(INSERT_PRODUCTS_SQL, toColumnArrays(toCreate))
      if (toUpdate.length) await q.query(UPDATE_PRODUCTS_SQL, toColumnArrays(toUpdate))

      const withStock = items.map((i) => i.input).filter((p) => p.cantidad > 0)
      if (withStock.length) await insertImportStockEntries(q, withStock, batchId)

      const result = { batchId, created: toCreate.length, updated: toUpdate.length, stockAdded: withStock.reduce((sum, p) => sum + p.cantidad, 0) }
      await audit(q, actor, 'import.commit', { ...result, sha256: claimed.rows[0].file_sha256 })
      return result
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict('DATA_CHANGED', DATA_CHANGED_MSG)
    throw e
  }
}

export async function cancelBatch(db: Db, actor: string, batchId: string) {
  const cancelled = await db.query(`UPDATE import_batches SET status='cancelled', payload='[]'::jsonb WHERE id=$1 AND status='pending' RETURNING id`, [batchId])
  if (cancelled.rows[0]) { await audit(db, actor, 'import.cancel', { batchId }); return }
  const exists = await db.query('SELECT 1 FROM import_batches WHERE id=$1', [batchId])
  if (!exists.rows[0]) throw notFound('La carga indicada no existe.')
  throw conflict('BATCH_NOT_PENDING', 'La carga ya no se puede cancelar.')
}

// ───────────────────── SQL masivo (INSERT/UPDATE de muchos productos en una query) ─────────────────────

/** Columnas como arrays paralelos para INSERT/UPDATE masivo vía UNNEST (una sola query, parametrizada). */
function toColumnArrays(products: ProductInput[]) {
  return [
    products.map((p) => p.codigo), products.map((p) => p.nombre), products.map((p) => p.marca),
    products.map((p) => normalizeKey(p.nombre)), products.map((p) => normalizeKey(p.marca)), products.map((p) => p.tipo),
    products.map((p) => p.precio), products.map((p) => p.precio_100g), products.map((p) => p.precio_250g), products.map((p) => p.precio_costo ?? null),
    products.map((p) => p.cantidad), products.map((p) => p.es_oferta),
    products.map((p) => p.categoria_id), products.map((p) => p.descripcion),
    products.map((p) => p.precio_costo !== undefined),
  ]
}
const UNNEST_PRODUCTS = `unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[],
                       $10::text[], $11::int[], $12::bool[], $13::bigint[], $14::text[], $15::bool[])
                       AS t(code, name, brand, nk, bk, kind, pu, p1, p2, cost, qty, offer, cat, descr, cost_set)`
const INSERT_PRODUCTS_SQL = `
  INSERT INTO products (code, name, brand, name_key, brand_key, kind, price_unit, price_100g, price_250g, cost_price, stock, is_offer,
                        category_id, description, last_entry_at)
  SELECT t.code, t.name, t.brand, t.nk, t.bk, t.kind::product_kind, t.pu::numeric, t.p1::numeric, t.p2::numeric, t.cost::numeric,
         t.qty, t.offer, t.cat, t.descr, CASE WHEN t.qty > 0 THEN now() END
  FROM ${UNNEST_PRODUCTS}`
/**
 * Al actualizar también se reactivan los productos eliminados (`deleted_at = NULL`).
 * Datos de pieza: el Excel no los trae, así que se conservan los que siguen correspondiendo y el resto queda en NULL
 * (un CASE sin ELSE): peso, merma y % por kilo solo en pesables; los % de 250 g solo en pesables por tramos (`p1`).
 */
const UPDATE_PRODUCTS_SQL = `
  UPDATE products p SET name = t.name, brand = t.brand, name_key = t.nk, brand_key = t.bk, kind = t.kind::product_kind,
         price_unit = t.pu::numeric, price_100g = t.p1::numeric, price_250g = t.p2::numeric,
         cost_price = CASE WHEN t.cost_set THEN t.cost::numeric ELSE p.cost_price END,
         is_offer = t.offer, category_id = t.cat, description = t.descr, stock = p.stock + t.qty,
         last_entry_at = CASE WHEN t.qty > 0 THEN now() ELSE p.last_entry_at END, deleted_at = NULL, updated_at = now(),
         piece_weight_kg = CASE WHEN t.kind = 'pesable' THEN p.piece_weight_kg END,
         waste_pct = CASE WHEN t.kind = 'pesable' THEN p.waste_pct END,
         margin_kg_pct = CASE WHEN t.kind = 'pesable' THEN p.margin_kg_pct END,
         margin_lt250_pct = CASE WHEN t.p1 IS NOT NULL THEN p.margin_lt250_pct END,
         margin_gte250_pct = CASE WHEN t.p1 IS NOT NULL THEN p.margin_gte250_pct END
  FROM ${UNNEST_PRODUCTS} WHERE p.code = t.code`
