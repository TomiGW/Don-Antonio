import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import ExcelJS from 'exceljs'
import type { Db } from '../../src/db/db.js'
import { buildAuthedApp } from '../helpers/auth.js'
import { resetDb } from '../helpers/reset.js'

const unit = (o: Record<string, unknown> = {}) => ({
  nombre: 'Queso cremoso', marca: 'La Serenísima', categoria: 'Lacteos', tipo: 'unitario', precio: 1500, precio_costo: 900, cantidad: 10, ...o,
})

describe('borrado de ventas, invariante de stock e historial whole_unit', () => {
  let app: FastifyInstance, db: Db, auth: Record<string, string>
  beforeAll(async () => { ({ app, db, auth } = await buildAuthedApp({ loginRateLimitMax: 1000 })) })
  afterAll(async () => { await app.close() })
  beforeEach(async () => { await resetDb(db) })

  const call = (method: string, url: string, payload?: unknown, headers = auth) =>
    app.inject({ method: method as any, url: `/api/v1${url}`, payload: payload as any, headers })
  const load = async (o: Record<string, unknown> = {}) => (await call('POST', '/products', unit(o))).json().codigo as string
  const sell = async (items: [string, number][]) =>
    (await call('POST', '/sales', { items: items.map(([codigo, cantidad]) => ({ codigo, cantidad })), forma_pago: 'debito' })).json().id as string
  /** Productos cuyo stock no coincide con la suma del libro. */
  const unbalanced = async () => (await db.query(
    `SELECT p.code FROM products p LEFT JOIN stock_entries e ON e.product_id = p.id
      GROUP BY p.id HAVING p.stock <> COALESCE(SUM(e.delta), 0)`)).rows
  const stockOf = async (code: string) => Number((await db.query('SELECT stock FROM products WHERE code=$1', [code])).rows[0].stock)

  it('mezcla de borrados con y sin devolver: el libro siempre cierra y las métricas excluyen las borradas', async () => {
    const a = await load()
    const b = await load({ nombre: 'Yogur' })
    const v1 = await sell([[a, 2], [b, 1]])
    const v2 = await sell([[a, 3]])
    expect((await call('DELETE', `/sales/${v1}?devolver_stock=false`)).statusCode).toBe(200)
    expect((await call('DELETE', `/sales/${v2}?devolver_stock=true`)).json().unidades_devueltas).toBe(3)
    expect(await stockOf(a)).toBe(8)
    expect(await stockOf(b)).toBe(9)
    expect(await unbalanced()).toEqual([])
    expect((await call('GET', '/sales/stats')).json()).toMatchObject({ total: 0, ventas: 0, mas_vendidos: [] })
  })

  it('borrada sin devolver, no se puede volver a borrar para recuperar el stock', async () => {
    const a = await load()
    const v = await sell([[a, 4]])
    await call('DELETE', `/sales/${v}?devolver_stock=false`)
    expect((await call('DELETE', `/sales/${v}?devolver_stock=true`)).statusCode).toBe(404)
    expect(await stockOf(a)).toBe(6)
    expect(await unbalanced()).toEqual([])
  })

  it('dos borrados simultáneos con distinta opción: uno solo gana', async () => {
    const a = await load()
    const v = await sell([[a, 4]])
    const res = await Promise.all([call('DELETE', `/sales/${v}?devolver_stock=true`), call('DELETE', `/sales/${v}?devolver_stock=false`)])
    expect(res.map((r) => r.statusCode).sort()).toEqual([200, 404])
    expect(await stockOf(a)).toBe(res[0]!.statusCode === 200 ? 10 : 6)
    expect(await unbalanced()).toEqual([])
  })

  it('parámetro repetido ⇒ 400; sin sesión ⇒ 401; en ambos la venta sigue', async () => {
    const a = await load()
    const v = await sell([[a, 1]])
    expect((await call('DELETE', `/sales/${v}?devolver_stock=true&devolver_stock=false`)).statusCode).toBe(400)
    expect((await call('DELETE', `/sales/${v}?devolver_stock=false`, undefined, {})).statusCode).toBe(401)
    expect((await call('GET', '/sales')).json().total).toBe(1)
    expect(await stockOf(a)).toBe(9)
  })

  it('movimientos whole_unit históricos no rompen listado, ajuste, ventas, métricas ni exportaciones', async () => {
    const a = await load()
    await db.query(`INSERT INTO stock_entries (product_id, delta, unit_cost, source) SELECT id, -1, cost_price, 'whole_unit' FROM products WHERE code=$1`, [a])
    await db.query('UPDATE products SET stock = stock - 1 WHERE code=$1', [a])
    expect((await call('GET', '/products')).json().items[0].stock).toBe(9)
    const v = await sell([[a, 2]])
    expect((await call('PATCH', `/products/${a}/stock`, { stock: 5 })).statusCode).toBe(200)
    expect(await unbalanced()).toEqual([])
    expect((await call('GET', '/sales/stats')).json().ventas).toBe(1)

    const sheet = async (url: string) => {
      const res = await call('GET', url)
      expect(res.statusCode).toBe(200)
      const wb = new ExcelJS.Workbook()
      await wb.xlsx.load(res.rawPayload as any)
      return JSON.stringify(wb.worksheets[0]!.getSheetValues())
    }
    expect(await sheet('/imports/products/export')).toContain('Queso cremoso')
    expect(await sheet('/sales/export')).toContain(v)
  })

  it('la consulta del candado encuentra el código exacto aunque otro nombre lo contenga', async () => {
    const a = await load()
    await load({ nombre: `Aaa repuesto de ${a}` }) // ordena antes que el buscado
    const res = await call('GET', `/products?q=${encodeURIComponent(a)}&limit=200`)
    expect(res.statusCode).toBe(200)
    expect(res.json().items.filter((p: { codigo: string }) => p.codigo === a)).toHaveLength(1)
  })

  it('reduce-stock ya no existe (404) para productos existentes', async () => {
    const a = await load({ tipo: 'pesable', categoria: 'Fiambres', precio: undefined, precio_100g: 1000, precio_250g: 2300 })
    expect((await call('POST', `/products/${a}/reduce-stock`)).statusCode).toBe(404)
  })
})
