import type { Db } from '../../db/db.js'
import { AppError, badRequest, conflict, notFound, unprocessable } from '../../errors.js'
import { normalizeKey } from '../../domain/normalize.js'
import { validateProductInput, invalidMsg, type ProductInput } from '../../domain/validation.js'
import { audit, isUniqueViolation } from '../common/audit.js'
import * as repo from './repo.js'

const DUP_MSG = 'Ya existe un producto con ese nombre y marca. Seleccionalo de la lista para sumarle stock.'

function validated(raw: Record<string, unknown>): ProductInput {
  const r = validateProductInput(raw)
  if (!r.ok) throw badRequest(r.errors[0]!.message, r.errors)
  return r.value
}

export type LoadAction = 'created' | 'stock_added' | 'updated'

/** Carga manual: producto nuevo (sin código) o edición + suma de stock de uno existente (con código). */
export async function manualLoad(db: Db, actor: string, raw: Record<string, unknown>) {
  const input = validated(raw)
  try {
    return await db.tx(async (q) => {
      let code: string, stock: number, action: LoadAction
      let productId: number | string
      if (input.codigo) {
        const existing = await repo.findActiveForUpdate(q, input.codigo)
        if (!existing) throw notFound(`El producto '${input.codigo}' no existe.`)
        productId = existing.id
        stock = await repo.updateProductAddStock(q, productId, input)
        code = existing.code
        action = input.cantidad > 0 ? 'stock_added' : 'updated'
      } else {
        const created = await repo.insertProduct(q, input)
        productId = created.id
        code = created.code
        stock = input.cantidad
        action = 'created'
      }
      if (input.cantidad > 0) {
        const distributorId = await repo.upsertDistributor(q, input.distribuidor)
        await repo.insertEntry(q, { productId, distributorId, delta: input.cantidad, unitCost: input.precio_costo, source: 'manual' })
      }
      await audit(q, actor, action === 'created' ? 'product.create' : 'product.stock_add', { codigo: code, cantidad: input.cantidad })
      return { codigo: code, accion: action, stock }
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict('DUPLICATE_PRODUCT', DUP_MSG)
    throw e
  }
}

export async function suggest(db: Db, q: string) {
  const esc = (s: string) => s.replace(/[\\%_]/g, '\\$&')
  const key = esc(normalizeKey(q))
  if (key === '') return { items: [] }
  const r = await db.query<repo.ProductRow>(
    `SELECT * FROM products
     WHERE deleted_at IS NULL AND (name_key LIKE $1 ESCAPE '\\' OR code LIKE $2 ESCAPE '\\')
     ORDER BY (name_key LIKE $3 ESCAPE '\\') DESC, name_key, id
     LIMIT 10`,
    [`%${key}%`, `${esc(q.trim().toUpperCase())}%`, `${key}%`])
  return { items: r.rows.map(repo.toDto) }
}

/** Listado paginado de productos activos, con búsqueda opcional por nombre o código. */
export async function listProducts(db: Db, opts: { q?: string; limit: number; offset: number }) {
  const esc = (s: string) => s.replace(/[\\%_]/g, '\\$&')
  const q = opts.q?.trim() ?? ''
  const key = q ? esc(normalizeKey(q)) : ''
  const where = key
    ? `deleted_at IS NULL AND (name_key LIKE $1 ESCAPE '\\' OR code LIKE $2 ESCAPE '\\')`
    : 'deleted_at IS NULL'
  const params: unknown[] = key ? [`%${key}%`, `${esc(q.toUpperCase())}%`] : []
  const n = params.length
  const [rows, count] = await Promise.all([
    db.query<repo.ProductRow>(
      `SELECT * FROM products WHERE ${where} ORDER BY name_key, id LIMIT $${n + 1} OFFSET $${n + 2}`,
      [...params, opts.limit, opts.offset]),
    db.query<{ n: string }>(`SELECT count(*) AS n FROM products WHERE ${where}`, params),
  ])
  return {
    items: rows.rows.map((r) => ({ ...repo.toDto(r), ultimo_ingreso: r.last_entry_at ? new Date(r.last_entry_at).toISOString() : null })),
    total: Number(count.rows[0]!.n),
  }
}

const CATALOG_PRICE_FIELDS = ['precio', 'precio_100g', 'precio_250g']

export async function editProduct(db: Db, actor: string, codigo: string, body: Record<string, unknown>) {
  try {
    return await db.tx(async (q) => {
      const existing = await repo.findActiveForUpdate(q, codigo)
      if (!existing) throw notFound(`El producto '${codigo}' no existe.`)
      const base: Record<string, unknown> = { ...repo.toDto(existing), cantidad: 0 }
      delete base.stock
      const tipoChanged = typeof body.tipo === 'string' && normalizeKey(body.tipo) !== existing.kind
      if (tipoChanged) for (const f of CATALOG_PRICE_FIELDS) delete base[f]
      const input = validated({ ...base, ...body })
      await repo.updateProductAddStock(q, existing.id, input)
      await audit(q, actor, 'product.edit', { codigo, campos: Object.keys(body) })
      return { codigo }
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict('DUPLICATE_PRODUCT', DUP_MSG)
    throw e
  }
}

export async function adjustStock(db: Db, actor: string, codigo: string, newStock: number) {
  return db.tx(async (q) => {
    const p = await repo.findActiveForUpdate(q, codigo)
    if (!p) throw notFound(`El producto '${codigo}' no existe.`)
    if (p.kind !== 'pesable') {
      throw unprocessable('STOCK_ADJUST_NOT_ALLOWED', 'El ajuste manual de stock solo está disponible para productos pesables.')
    }
    const delta = newStock - p.stock
    if (delta !== 0) {
      await repo.insertEntry(q, { productId: p.id, distributorId: null, delta, unitCost: p.cost_price, source: 'adjustment' })
      await q.query('UPDATE products SET stock=$2, updated_at=now() WHERE id=$1', [p.id, newStock])
      await audit(q, actor, 'product.stock_adjust', { codigo, anterior: p.stock, nuevo: newStock })
    }
    return { codigo, stock: newStock }
  })
}

const CODE_RE = /^[A-Za-z0-9._-]{1,32}$/

export async function deleteProducts(db: Db, actor: string, codes: string[]) {
  if (!codes.every((c) => CODE_RE.test(c))) throw new AppError(400, 'VALIDATION', invalidMsg('codigo'), [{ field: 'codigo', code: 'INVALID', message: invalidMsg('codigo') }])
  const unique = [...new Set(codes.map((c) => c.toUpperCase()))]
  return db.tx(async (q) => {
    const r = await q.query<{ code: string }>(
      `UPDATE products SET deleted_at = now(), updated_at = now()
       WHERE code = ANY($1::text[]) AND deleted_at IS NULL RETURNING code`, [unique])
    const done = new Set(r.rows.map((x) => x.code))
    const deleted = unique.filter((c) => done.has(c))
    const warnings = unique.filter((c) => !done.has(c)).map((codigo) => ({ codigo, message: `El producto '${codigo}' no existe.` }))
    if (deleted.length) await audit(q, actor, 'product.delete', { codigos: deleted })
    return { deleted, warnings }
  })
}
