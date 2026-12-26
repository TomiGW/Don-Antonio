/**
 * Acceso a datos de ventas. Solo SQL: las reglas de negocio viven en `service.ts`.
 * Los NUMERIC llegan como string; el DTO los pasa a número.
 */
import type { Queryable } from '../../db/db.js'
import type { PaymentMethod } from '../../domain/sales.js'

/** Zona horaria con la que se cortan los días ("últimos 30 días", etc.). */
export const TIME_ZONE = 'America/Argentina/Buenos_Aires'

export interface SaleRow {
  id: string | number
  code: string
  sold_at: Date | string
  total: string
  payment_method: PaymentMethod
  amount_paid: string | null
  change_given: string | null
}

export interface SaleItemRow {
  sale_id: string | number
  product_id: string | number
  product_code: string
  product_name: string
  kind: 'pesable' | 'unitario'
  quantity: number
  unit_price: string
  line_total: string
}

export interface NewSaleItem {
  productId: number | string; code: string; name: string; kind: 'pesable' | 'unitario'
  quantity: number; unitPrice: string; lineTotal: string
}

const num = (v: string | null) => (v === null ? null : Number(v))

/** Fila de venta + sus líneas → objeto de la API (nombres en español). `productos` y `precios` son clave:valor por código. */
export function toDto(s: SaleRow, items: SaleItemRow[]) {
  return {
    id: s.code,
    fecha: new Date(s.sold_at).toISOString(),
    productos: Object.fromEntries(items.map((i) => [i.product_code, i.quantity])),
    precios: Object.fromEntries(items.map((i) => [i.product_code, Number(i.unit_price)])),
    items: items.map((i) => ({
      codigo: i.product_code, nombre: i.product_name, tipo: i.kind, cantidad: i.quantity,
      precio_unitario: Number(i.unit_price), subtotal: Number(i.line_total),
    })),
    total: Number(s.total),
    forma_pago: s.payment_method,
    pago_cliente: num(s.amount_paid),
    vuelto: num(s.change_given),
  }
}

export async function insertSale(q: Queryable, s: { total: string; method: PaymentMethod; paid: string | null; change: string | null }): Promise<SaleRow> {
  const r = await q.query<SaleRow>(
    `INSERT INTO sales (code, total, payment_method, amount_paid, change_given)
     VALUES ('V-' || lpad(nextval('sale_code_seq')::text, 6, '0'), $1, $2::payment_method, $3, $4)
     RETURNING id, code, sold_at, total, payment_method, amount_paid, change_given`,
    [s.total, s.method, s.paid, s.change])
  return r.rows[0]!
}

export async function insertItems(q: Queryable, saleId: number | string, items: NewSaleItem[]): Promise<SaleItemRow[]> {
  const out: SaleItemRow[] = []
  for (const i of items) {
    const r = await q.query<SaleItemRow>(
      `INSERT INTO sale_items (sale_id, product_id, product_code, product_name, kind, quantity, unit_price, line_total)
       VALUES ($1, $2, $3, $4, $5::product_kind, $6, $7, $8)
       RETURNING sale_id, product_id, product_code, product_name, kind, quantity, unit_price, line_total`,
      [saleId, i.productId, i.code, i.name, i.kind, i.quantity, i.unitPrice, i.lineTotal])
    out.push(r.rows[0]!)
  }
  return out
}

/** Líneas de varias ventas, en el orden en que se cargaron. */
export async function itemsOf(q: Queryable, saleIds: Array<number | string>): Promise<Map<string, SaleItemRow[]>> {
  const map = new Map<string, SaleItemRow[]>()
  if (saleIds.length === 0) return map
  const r = await q.query<SaleItemRow>(
    `SELECT sale_id, product_id, product_code, product_name, kind, quantity, unit_price, line_total
     FROM sale_items WHERE sale_id = ANY($1::bigint[]) ORDER BY id`, [saleIds])
  for (const row of r.rows) {
    const key = String(row.sale_id)
    map.set(key, [...(map.get(key) ?? []), row])
  }
  return map
}

const SALE_COLUMNS = 'id, code, sold_at, total, payment_method, amount_paid, change_given'

/** Ventas no borradas, las más nuevas primero. */
export async function pageOfSales(q: Queryable, limit: number, offset: number): Promise<{ rows: SaleRow[]; total: number }> {
  const [rows, count] = await Promise.all([
    q.query<SaleRow>(`SELECT ${SALE_COLUMNS} FROM sales WHERE deleted_at IS NULL ORDER BY sold_at DESC, id DESC LIMIT $1 OFFSET $2`, [limit, offset]),
    q.query<{ n: string }>('SELECT count(*) AS n FROM sales WHERE deleted_at IS NULL'),
  ])
  return { rows: rows.rows, total: Number(count.rows[0]!.n) }
}

/** Todas las ventas no borradas, de la más vieja a la más nueva (para exportar). */
export async function allSales(q: Queryable): Promise<SaleRow[]> {
  return (await q.query<SaleRow>(`SELECT ${SALE_COLUMNS} FROM sales WHERE deleted_at IS NULL ORDER BY sold_at, id`)).rows
}

/** Busca una venta no borrada, sin bloquearla. */
export async function findActive(q: Queryable, code: string): Promise<SaleRow | undefined> {
  return (await q.query<SaleRow>(`SELECT ${SALE_COLUMNS} FROM sales WHERE code = $1 AND deleted_at IS NULL`, [code])).rows[0]
}

/** Busca una venta no borrada y la bloquea hasta el fin de la transacción. */
export async function findActiveForUpdate(q: Queryable, code: string): Promise<SaleRow | undefined> {
  return (await q.query<SaleRow>(`SELECT ${SALE_COLUMNS} FROM sales WHERE code = $1 AND deleted_at IS NULL FOR UPDATE`, [code])).rows[0]
}

export async function markDeleted(q: Queryable, id: number | string) {
  await q.query('UPDATE sales SET deleted_at = now() WHERE id = $1', [id])
}

/** Hoy (fecha de Buenos Aires, `YYYY-MM-DD`). */
export async function today(q: Queryable): Promise<string> {
  return (await q.query<{ d: string }>(`SELECT ((now() AT TIME ZONE '${TIME_ZONE}')::date)::text AS d`)).rows[0]!.d
}

/** Ventas por día (fecha de Buenos Aires) desde `since` (inclusive). */
export async function dailyTotals(q: Queryable, since: string) {
  const r = await q.query<{ day: string; total: string; n: string }>(
    `SELECT ((sold_at AT TIME ZONE '${TIME_ZONE}')::date)::text AS day, sum(total) AS total, count(*) AS n
     FROM sales WHERE deleted_at IS NULL AND (sold_at AT TIME ZONE '${TIME_ZONE}')::date >= $1::date
     GROUP BY 1`, [since])
  return r.rows
}

/** Productos más vendidos desde `since` (inclusive), por facturación. `quantity` = unidades, o gramos en pesables. */
export async function topProducts(q: Queryable, since: string, limit: number) {
  const r = await q.query<{ code: string; name: string; kind: 'pesable' | 'unitario'; quantity: string; revenue: string }>(
    `SELECT max(i.product_code) AS code, max(i.product_name) AS name, i.kind, sum(i.quantity) AS quantity, sum(i.line_total) AS revenue
     FROM sale_items i JOIN sales s ON s.id = i.sale_id
     WHERE s.deleted_at IS NULL AND (s.sold_at AT TIME ZONE '${TIME_ZONE}')::date >= $1::date
     GROUP BY i.product_id, i.kind ORDER BY sum(i.line_total) DESC, max(i.product_code) LIMIT $2`, [since, limit])
  return r.rows
}
