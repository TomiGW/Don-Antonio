/**
 * Reglas de negocio de productos: carga manual, listado, autocompletado, edición,
 * ajuste de stock y borrado lógico. El SQL está en `repo.ts`; las rutas en `routes.ts`.
 */
import type { Db, Queryable } from '../../db/db.js'
import { isUniqueViolation } from '../../db/errors.js'
import { badRequest, conflict, invalidField, notFound } from '../../errors.js'
import { findCategory, indexCategories, parseKind, priceShape, type CategoryIndex } from '../../domain/categories.js'
import { suggestPrice } from '../../domain/pricing.js'
import { centsToNumber } from '../../domain/labelPrice.js'
import {
  PIECE_FIELDS, PRODUCT_CODE_RE, pieceFieldsFor, validatePreviewInput, validateProductInput, type ProductInput,
} from '../../domain/validation.js'
import { audit } from '../common/audit.js'
import { listCategories } from '../categories/repo.js'
import * as repo from './repo.js'

const DUPLICATE_PRODUCT_MSG = 'Ya existe un producto con ese nombre y marca. Seleccionalo de la lista para sumarle stock.'
const SUGGESTIONS_LIMIT = 10

/** Categorías vigentes, indexadas para validar la categoría cargada. */
const loadCategories = async (q: Queryable) => indexCategories(await listCategories(q))

/** Valida los datos crudos o lanza un 400 con todos los errores de campo. */
function validatedOrThrow(raw: Record<string, unknown>, categories: CategoryIndex): ProductInput {
  const result = validateProductInput(raw, categories)
  if (!result.ok) throw badRequest(result.errors[0]!.message, result.errors)
  return result.value
}

/** Ejecuta `work`; si la base rechaza por nombre+marca repetidos, responde 409 DUPLICATE_PRODUCT. */
async function translateDuplicate<T>(work: () => Promise<T>): Promise<T> {
  try { return await work() } catch (e) {
    if (isUniqueViolation(e)) throw conflict('DUPLICATE_PRODUCT', DUPLICATE_PRODUCT_MSG)
    throw e
  }
}

export type LoadAction = 'created' | 'stock_added' | 'updated'

/**
 * Carga manual:
 *  - sin `codigo` → crea un producto nuevo (código autogenerado);
 *  - con `codigo` → actualiza el catálogo del existente y le suma `cantidad` al stock.
 * Si la cantidad es > 0 se registra el ingreso en el libro de stock con su distribuidor y costo.
 */
export async function manualLoad(db: Db, actor: string, raw: Record<string, unknown>) {
  return translateDuplicate(() => db.tx(async (q) => {
    const input = validatedOrThrow(raw, await loadCategories(q))
    let productId: number | string
    let code: string
    let stock: number
    let action: LoadAction
    let resultingCost: string | null = input.precio_costo ?? null // costo del producto tras la carga (puede ser NULL)

    if (input.codigo) {
      const existing = await repo.findActiveForUpdate(q, input.codigo)
      if (!existing) throw notFound(`El producto '${input.codigo}' no existe.`)
      productId = existing.id
      if (input.precio_costo === undefined) resultingCost = existing.cost_price // vacío: conserva el costo actual
      code = existing.code
      stock = await repo.updateProductAddStock(q, productId, input)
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
      await repo.insertEntry(q, { productId, distributorId, delta: input.cantidad, unitCost: resultingCost, source: 'manual' })
    }
    await audit(q, actor, action === 'created' ? 'product.create' : 'product.stock_add', { codigo: code, cantidad: input.cantidad })
    return { codigo: code, accion: action, stock }
  }))
}

/** Precio sugerido por la calculadora. Función pura sobre la entrada: no toca la base. */
export function previewPrice(raw: Record<string, unknown>) {
  const result = validatePreviewInput(raw)
  if (!result.ok) throw badRequest(result.errors[0]!.message, result.errors)
  const s = suggestPrice(result.value)
  const money = (cents: number | null) => (cents === null ? null : centsToNumber(cents))
  return {
    modalidad: result.value.mode,
    precio: money(s.priceCents),
    precio_100g: money(s.price100gCents),
    precio_250g: money(s.price250gCents),
    precio_kg_referencia: money(s.kgReferenceCents),
    costo_kg: money(s.costPerKgCents),
    faltan: s.missing,
    fuera_de_rango: s.outOfRange,
  }
}

/** Autocompletado del formulario: hasta 10 productos por nombre o código; los que empiezan igual van primero. */
export async function suggest(db: Db, text: string) {
  const { where, params, nameStartsWith } = repo.activeProductsFilter(text)
  if (params.length === 0) return { items: [] }
  const result = await db.query<repo.ProductRow>(
    `${repo.PRODUCT_SELECT} WHERE ${where}
     ORDER BY (p.name_key LIKE $3 ESCAPE '\\') DESC, p.name_key, p.id
     LIMIT ${SUGGESTIONS_LIMIT}`,
    [...params, nameStartsWith])
  return { items: result.rows.map(repo.toDto) }
}

/** Listado paginado de productos activos (orden alfabético), con búsqueda opcional por nombre o código. */
export async function listProducts(db: Db, opts: { q?: string; limit: number; offset: number }) {
  const { where, params } = repo.activeProductsFilter(opts.q)
  const next = params.length
  const [rows, count] = await Promise.all([
    db.query<repo.ProductRow>(
      `${repo.PRODUCT_SELECT} WHERE ${where} ORDER BY p.name_key, p.id LIMIT $${next + 1} OFFSET $${next + 2}`,
      [...params, opts.limit, opts.offset]),
    db.query<{ n: string }>(`SELECT count(*) AS n FROM products p WHERE ${where}`, params),
  ])
  return {
    items: rows.rows.map((r) => ({ ...repo.toDto(r), ultimo_ingreso: r.last_entry_at ? new Date(r.last_entry_at).toISOString() : null })),
    total: Number(count.rows[0]!.n),
  }
}

const PRICE_FIELDS = ['precio', 'precio_100g', 'precio_250g']

/**
 * Edita los datos del catálogo (no toca stock ni código). Los campos no enviados conservan su valor.
 * Si cambia el tipo (unitario ↔ pesable) o la forma de cobrar (por tramos ↔ precio único), se descartan los
 * precios viejos —un precio por unidad no es lo mismo que uno por kilo—: hay que enviar los que corresponden.
 */
export async function editProduct(db: Db, actor: string, codigo: string, changes: Record<string, unknown>) {
  return translateDuplicate(() => db.tx(async (q) => {
    const existing = await repo.findActiveForUpdate(q, codigo)
    if (!existing) throw notFound(`El producto '${codigo}' no existe.`)

    const categories = await loadCategories(q)
    const current: Record<string, unknown> = { ...repo.toDto(existing), cantidad: 0 }
    delete current.stock
    const merged = { ...current, ...changes }
    const newKind = parseKind(merged.tipo)
    const newShape = priceShape(newKind, findCategory(categories, merged.categoria))
    const oldShape = existing.price_100g !== null ? 'tiers' : 'single'
    const pricesChangedMeaning = (newKind !== null && newKind !== existing.kind) || (newShape !== null && newShape !== oldShape)
    if (pricesChangedMeaning) for (const field of PRICE_FIELDS) if (!(field in changes)) delete merged[field]
    // Datos de pieza que dejan de corresponder (p. ej. pasa a unitario): se descartan y quedan en NULL.
    const applicable = pieceFieldsFor(newKind, newShape)
    for (const field of PIECE_FIELDS) if (!applicable.includes(field) && !(field in changes)) delete merged[field]

    const input = validatedOrThrow(merged, categories)
    await repo.updateProductAddStock(q, existing.id, input) // cantidad = 0: no cambia el stock
    await audit(q, actor, 'product.edit', { codigo, campos: Object.keys(changes) })
    return { codigo }
  }))
}

/** Ajuste manual del stock (unitarios y pesables): fija el valor absoluto. Queda registrado como movimiento. */
export async function adjustStock(db: Db, actor: string, codigo: string, newStock: number) {
  return db.tx(async (q) => {
    const product = await repo.findActiveForUpdate(q, codigo)
    if (!product) throw notFound(`El producto '${codigo}' no existe.`)
    const delta = newStock - product.stock
    if (delta !== 0) {
      await repo.insertEntry(q, { productId: product.id, distributorId: null, delta, unitCost: product.cost_price, source: 'adjustment' })
      await q.query('UPDATE products SET stock=$2, updated_at=now() WHERE id=$1', [product.id, newStock])
      await audit(q, actor, 'product.stock_adjust', { codigo, anterior: product.stock, nuevo: newStock })
    }
    return { codigo, stock: newStock }
  })
}

/** Borrado lógico (se conserva el historial). Los códigos que no existen no fallan: se informan en `warnings`. */
export async function deleteProducts(db: Db, actor: string, codes: string[]) {
  if (!codes.every((c) => PRODUCT_CODE_RE.test(c))) throw invalidField('codigo')
  const unique = [...new Set(codes.map((c) => c.toUpperCase()))]
  return db.tx(async (q) => {
    const r = await q.query<{ code: string }>(
      `UPDATE products SET deleted_at = now(), updated_at = now()
       WHERE code = ANY($1::text[]) AND deleted_at IS NULL RETURNING code`, [unique])
    const deletedSet = new Set(r.rows.map((x) => x.code))
    const deleted = unique.filter((c) => deletedSet.has(c))
    const warnings = unique.filter((c) => !deletedSet.has(c)).map((codigo) => ({ codigo, message: `El producto '${codigo}' no existe.` }))
    if (deleted.length) await audit(q, actor, 'product.delete', { codigos: deleted })
    return { deleted, warnings }
  })
}
