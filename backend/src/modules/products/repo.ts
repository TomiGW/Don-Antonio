/**
 * Acceso a datos de productos, distribuidores y movimientos de stock.
 * Solo SQL: las reglas de negocio viven en `service.ts`.
 */
import type { Queryable } from '../../db/db.js'
import { normalizeKey } from '../../domain/normalize.js'
import { PIECE_FIELDS, type PieceField, type ProductInput } from '../../domain/validation.js'

/** Fila de la tabla `products` (los NUMERIC llegan como string para no perder precisión). */
export interface ProductRow {
  id: string | number
  code: string
  name: string
  brand: string
  description: string | null
  /** Nombre de la categoría (JOIN con `categories`); null en productos viejos sin categoría. */
  category_name: string | null
  kind: 'pesable' | 'unitario'
  price_unit: string | null
  price_100g: string | null
  price_250g: string | null
  cost_price: string | null
  piece_weight_kg: string | null
  waste_pct: string | null
  margin_kg_pct: string | null
  margin_lt250_pct: string | null
  margin_gte250_pct: string | null
  stock: number
  is_offer: boolean
  last_entry_at?: Date | string | null
}

const toNumberOrNull = (v: string | null) => (v === null ? null : Number(v))

/** Fila de la base → objeto de la API (nombres en español, precios como número). */
export const toDto = (r: ProductRow) => ({
  codigo: r.code, nombre: r.name, marca: r.brand, descripcion: r.description, categoria: r.category_name, tipo: r.kind,
  precio: toNumberOrNull(r.price_unit), precio_100g: toNumberOrNull(r.price_100g), precio_250g: toNumberOrNull(r.price_250g),
  precio_costo: toNumberOrNull(r.cost_price), stock: r.stock, es_oferta: r.is_offer,
  peso_pieza_kg: toNumberOrNull(r.piece_weight_kg), merma_pct: toNumberOrNull(r.waste_pct),
  margen_kg_pct: toNumberOrNull(r.margin_kg_pct), margen_menor_250_pct: toNumberOrNull(r.margin_lt250_pct),
  margen_desde_250_pct: toNumberOrNull(r.margin_gte250_pct),
})

/** SELECT base de productos: todas sus columnas más el nombre de la categoría. Los filtros usan el alias `p`. */
export const PRODUCT_SELECT = `SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id`

/** Escapa `\`, `%` y `_` para usar texto del usuario dentro de un LIKE ... ESCAPE '\'. */
const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&')

/**
 * Filtro de búsqueda por nombre (sin tildes/mayúsculas, en cualquier parte) o por código (prefijo).
 * Devuelve el trozo de WHERE y sus parámetros ($1, $2). Sin texto, solo filtra los no eliminados.
 * `nameStartsWith` es el patrón LIKE "empieza con" para ordenar primero las coincidencias al inicio del nombre.
 */
export function activeProductsFilter(text?: string): { where: string; params: string[]; nameStartsWith: string } {
  const trimmed = text?.trim() ?? ''
  const nameKey = escapeLike(normalizeKey(trimmed))
  if (nameKey === '') return { where: 'p.deleted_at IS NULL', params: [], nameStartsWith: '' }
  return {
    where: `p.deleted_at IS NULL AND (p.name_key LIKE $1 ESCAPE '\\' OR p.code LIKE $2 ESCAPE '\\')`,
    params: [`%${nameKey}%`, `${escapeLike(trimmed.toUpperCase())}%`],
    nameStartsWith: `${nameKey}%`,
  }
}

export async function findActiveByCode(q: Queryable, code: string): Promise<ProductRow | undefined> {
  const r = await q.query<ProductRow>(`${PRODUCT_SELECT} WHERE p.code = $1 AND p.deleted_at IS NULL`, [code])
  return r.rows[0]
}

/** Igual que `findActiveByCode` pero bloquea la fila hasta el fin de la transacción (para modificarla). */
export async function findActiveForUpdate(q: Queryable, code: string): Promise<ProductRow | undefined> {
  const r = await q.query<ProductRow>(`${PRODUCT_SELECT} WHERE p.code = $1 AND p.deleted_at IS NULL FOR UPDATE OF p`, [code])
  return r.rows[0]
}

/** Productos activos con exactamente ese nombre (comparación sin tildes/mayúsculas). Máx. 2: alcanza para detectar ambigüedad. */
export async function findActiveByName(q: Queryable, name: string): Promise<ProductRow[]> {
  const r = await q.query<ProductRow>(
    `${PRODUCT_SELECT} WHERE p.name_key = $1 AND p.deleted_at IS NULL ORDER BY p.id LIMIT 2`, [normalizeKey(name)])
  return r.rows
}

/** Crea el distribuidor si no existe (la comparación ignora tildes/mayúsculas) y devuelve su id. */
export async function upsertDistributor(q: Queryable, name: string | null): Promise<number | null> {
  if (!name) return null
  const r = await q.query<{ id: string }>(
    `INSERT INTO distributors (name, name_key) VALUES ($1, $2)
     ON CONFLICT (name_key) DO UPDATE SET name = distributors.name RETURNING id`, [name, normalizeKey(name)])
  return Number(r.rows[0]!.id)
}

/** Agrega un movimiento al libro de stock (`stock_entries`). `delta` es positivo salvo en ajustes manuales. */
export async function insertEntry(q: Queryable, e: {
  productId: number | string; distributorId: number | null; delta: number; unitCost: string | null
  source: 'manual' | 'import' | 'adjustment' | 'sale' | 'sale_reversal'; batchId?: string | null
}) {
  await q.query(
    `INSERT INTO stock_entries (product_id, distributor_id, delta, unit_cost, source, import_batch_id)
     VALUES ($1, $2, $3, $4, $5, $6)`, [e.productId, e.distributorId, e.delta, e.unitCost, e.source, e.batchId ?? null])
}

/** Suma (o resta, si `delta` es negativo) unidades al stock del producto. No escribe el libro: el llamador agrega su `insertEntry`. */
export async function addToStock(q: Queryable, id: number | string, delta: number) {
  await q.query('UPDATE products SET stock = stock + $2, updated_at = now() WHERE id = $1', [id, delta])
}

/** Inserta un producto nuevo con código autogenerado. Lanza 23505 si choca nombre+marca. */
export async function insertProduct(q: Queryable, p: ProductInput): Promise<{ id: number; code: string }> {
  const r = await q.query<{ id: string; code: string }>(
    `INSERT INTO products (code, name, brand, name_key, brand_key, description, category_id, kind, price_unit, price_100g,
                           price_250g, cost_price, stock, is_offer, last_entry_at,
                           piece_weight_kg, waste_pct, margin_kg_pct, margin_lt250_pct, margin_gte250_pct)
     VALUES ('P-' || lpad(nextval('product_code_seq')::text, 6, '0'), $1, $2, $3, $4, $5, $6, $7::product_kind, $8, $9, $10, $11,
             $12::int, $13, CASE WHEN $12::int > 0 THEN now() END, $14, $15, $16, $17, $18)
     RETURNING id, code`,
    [p.nombre, p.marca, normalizeKey(p.nombre), normalizeKey(p.marca), p.descripcion, p.categoria_id, p.tipo, p.precio,
     p.precio_100g, p.precio_250g, p.precio_costo ?? null, p.cantidad, p.es_oferta,
     p.peso_pieza_kg ?? null, p.merma_pct ?? null, p.margen_kg_pct ?? null, p.margen_menor_250_pct ?? null,
     p.margen_desde_250_pct ?? null])
  return { id: Number(r.rows[0]!.id), code: r.rows[0]!.code }
}

/** Columna de cada dato de pieza. */
const PIECE_COLUMNS: Record<PieceField, string> = {
  peso_pieza_kg: 'piece_weight_kg',
  merma_pct: 'waste_pct',
  margen_kg_pct: 'margin_kg_pct',
  margen_menor_250_pct: 'margin_lt250_pct',
  margen_desde_250_pct: 'margin_gte250_pct',
}
/** SET de los datos de pieza: de a pares (informado, valor) desde $16, en el orden de `PIECE_FIELDS`. */
const PIECE_SET = PIECE_FIELDS.map((f, i) => {
  const column = PIECE_COLUMNS[f]
  return `${column} = CASE WHEN $${16 + 2 * i}::bool THEN $${17 + 2 * i}::numeric ELSE ${column} END`
}).join(', ')

/** Actualiza el catálogo de un producto y le suma `p.cantidad` al stock. Devuelve el stock resultante. */
export async function updateProductAddStock(q: Queryable, id: number | string, p: ProductInput): Promise<number> {
  const r = await q.query<{ stock: number }>(
    `UPDATE products SET name=$2, brand=$3, name_key=$4, brand_key=$5, description=$6, category_id=$7, kind=$8::product_kind,
            price_unit=$9, price_100g=$10, price_250g=$11, cost_price = CASE WHEN $15::bool THEN $12::numeric ELSE cost_price END, is_offer=$13, stock = stock + $14::int,
            last_entry_at = CASE WHEN $14::int > 0 THEN now() ELSE last_entry_at END, updated_at = now(),
            ${PIECE_SET}
     WHERE id=$1 RETURNING stock`,
    [id, p.nombre, p.marca, normalizeKey(p.nombre), normalizeKey(p.marca), p.descripcion, p.categoria_id, p.tipo, p.precio,
     p.precio_100g, p.precio_250g, p.precio_costo ?? null, p.es_oferta, p.cantidad, p.precio_costo !== undefined,
     ...PIECE_FIELDS.flatMap((f) => [p[f] !== undefined, p[f] ?? null])])
  return r.rows[0]!.stock
}

/**
 * Productos activos para exportar a Excel, ordenados por categoría (alfabética por `name_key`; sin categoría al final),
 * luego nombre y marca. El distribuidor es el del último ingreso que tuvo uno.
 */
export async function listActiveForExport(q: Queryable): Promise<ExportRow[]> {
  const r = await q.query<ExportRow>(
    `SELECT p.code, p.name, p.brand, c.name AS category, p.kind, p.description, p.price_unit, p.price_100g, p.price_250g,
            p.cost_price, p.stock, p.is_offer, d.name AS distributor
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN LATERAL (
         SELECT d.name FROM stock_entries se JOIN distributors d ON d.id = se.distributor_id
          WHERE se.product_id = p.id ORDER BY se.entered_at DESC, se.id DESC LIMIT 1
       ) d ON true
      WHERE p.deleted_at IS NULL
      ORDER BY (c.id IS NULL), c.name_key, p.name_key, p.brand_key, p.id`)
  return r.rows
}

export interface ExportRow {
  code: string; name: string; brand: string; category: string | null; kind: 'pesable' | 'unitario'
  description: string | null; price_unit: string | null; price_100g: string | null; price_250g: string | null
  cost_price: string | null; stock: number; is_offer: boolean; distributor: string | null
}
