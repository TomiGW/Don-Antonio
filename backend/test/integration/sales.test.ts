import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import ExcelJS from 'exceljs'
import type { Db } from '../../src/db/db.js'
import { buildAuthedApp } from '../helpers/auth.js'
import { resetDb } from '../helpers/reset.js'

const unit = (o: Record<string, unknown> = {}) => ({
  nombre: 'Queso cremoso', marca: 'La Serenísima', categoria: 'Lacteos', tipo: 'unitario', precio: 1500, precio_costo: 900, cantidad: 10, ...o,
})
const peso = (o: Record<string, unknown> = {}) => ({
  nombre: 'Jamón cocido', marca: 'Paladini', categoria: 'Fiambres', tipo: 'pesable', precio_100g: 800, precio_250g: 760, precio_costo: 5000, cantidad: 3, ...o,
})

describe('ventas', () => {
  let app: FastifyInstance, db: Db, auth: Record<string, string>
  beforeAll(async () => { ({ app, db, auth } = await buildAuthedApp({ loginRateLimitMax: 1000 })) })
  afterAll(async () => { await app.close() })
  beforeEach(async () => { await resetDb(db) })

  const call = (method: string, url: string, payload?: unknown, headers = auth) => app.inject({ method: method as any, url, payload: payload as any, headers })
  const load = async (p: unknown) => (await call('POST', '/api/v1/products', p)).json().codigo as string
  const stockOf = async (code: string) => Number((await db.query('SELECT stock FROM products WHERE code=$1', [code])).rows[0].stock)
  const ledgerSum = async (code: string) => Number((await db.query(
    'SELECT COALESCE(SUM(e.delta),0) s FROM stock_entries e JOIN products p ON p.id=e.product_id WHERE p.code=$1', [code])).rows[0].s)
  const sell = (payload: unknown) => call('POST', '/api/v1/sales', payload)

  describe('POST /sales', () => {
    it('exige autenticación', async () => {
      expect((await call('POST', '/api/v1/sales', { items: [] }, {})).statusCode).toBe(401)
    })

    it('venta unitaria: baja el stock, guarda precios y deja el movimiento en el libro', async () => {
      const code = await load(unit())
      const res = await sell({ items: [{ codigo: code, cantidad: 3 }], forma_pago: 'transferencia' })
      expect(res.statusCode).toBe(200)
      const v = res.json()
      expect(v.id).toBe('V-000001')
      expect(v.total).toBe(4500)
      expect(v.productos).toEqual({ [code]: 3 })
      expect(v.precios).toEqual({ [code]: 1500 })
      expect(v).toMatchObject({ forma_pago: 'transferencia', pago_cliente: null, vuelto: null })
      expect(await stockOf(code)).toBe(7)
      expect(await ledgerSum(code)).toBe(7)
      expect(Number((await db.query(`SELECT count(*) n FROM stock_entries WHERE source='sale'`)).rows[0].n)).toBe(1)
    })

    it('el precio guardado no cambia si después se edita el producto', async () => {
      const code = await load(unit())
      const id = (await sell({ items: [{ codigo: code, cantidad: 1 }], forma_pago: 'debito' })).json().id
      await call('PATCH', `/api/v1/products/${code}`, { precio: 9999 })
      const list = (await call('GET', '/api/v1/sales')).json()
      expect(list.items[0]).toMatchObject({ id, total: 1500 })
    })

    it('un pesable que no es fiambre se cobra con su precio por kilo y tampoco descuenta stock', async () => {
      const pan = await load(unit({ nombre: 'Pan de campo', categoria: 'Veganos', tipo: 'pesable', precio: 4500 }))
      const res = await sell({ items: [{ codigo: pan, cantidad: 400 }], forma_pago: 'transferencia' })
      expect(res.statusCode).toBe(200)
      expect(res.json().items[0]).toMatchObject({ tipo: 'pesable', cantidad: 400, subtotal: 1800 })
      expect(res.json().total).toBe(1800)
      expect(await stockOf(pan)).toBe(10)
    })

    it('venta mixta: el fiambre se vende en gramos con el precio por tramo y no descuenta stock', async () => {
      const u = await load(unit())
      const f = await load(peso())
      const res = await sell({ items: [{ codigo: u, cantidad: 2 }, { codigo: f, cantidad: 500 }, ], forma_pago: 'efectivo', pago_cliente: 10000 })
      expect(res.statusCode).toBe(200)
      const v = res.json()
      // 500 g con el precio desde 250 g: 500 * 760 / 100 = 3800; + 2 * 1500
      expect(v.items.find((i: any) => i.codigo === f)).toMatchObject({ tipo: 'pesable', cantidad: 500, subtotal: 3800 })
      expect(v.total).toBe(6800)
      expect(v).toMatchObject({ pago_cliente: 10000, vuelto: 3200 })
      expect(await stockOf(f)).toBe(3)
      expect(await stockOf(u)).toBe(8)
    })

    it('menos de 250 g usa el precio por 100 g', async () => {
      const f = await load(peso())
      const v = (await sell({ items: [{ codigo: f, cantidad: 150 }], forma_pago: 'debito' })).json()
      expect(v.total).toBe(1200)
    })

    it('el precio con descuento (por 100 g) se aplica desde 250 g, no antes', async () => {
      const f = await load(peso())
      for (const [gramos, total] of [[249, 1992], [250, 1900], [350, 2660], [500, 3800]] as const) {
        const v = (await sell({ items: [{ codigo: f, cantidad: gramos }], forma_pago: 'debito' })).json()
        expect(v.items[0]).toMatchObject({ cantidad: gramos, precio_unitario: total, subtotal: total })
        expect(v.total).toBe(total)
      }
    })

    it('etiqueta y venta dan el mismo importe en los dos tramos, con redondeo al centavo', async () => {
      const f = await load(peso({ precio_100g: 800.55, precio_250g: 760.33 }))
      const casos = [[100, 800.55], [249, 1993.37], [250, 1900.83], [251, 1908.43], [333, 2531.9], [1000, 7603.3]] as const
      for (const [gramos, total] of casos) {
        const etiqueta = (await call('POST', '/api/v1/labels/preview', { codigo: f, peso_g: gramos })).json()
        const venta = (await sell({ items: [{ codigo: f, cantidad: gramos }], forma_pago: 'debito' })).json()
        expect({ gramos, etiqueta: etiqueta.precio, venta: venta.total }).toEqual({ gramos, etiqueta: total, venta: total })
      }
    })

    it('stock insuficiente ⇒ 422 y no se guarda nada', async () => {
      const a = await load(unit({ nombre: 'A', cantidad: 5 }))
      const b = await load(unit({ nombre: 'B', cantidad: 1 }))
      const res = await sell({ items: [{ codigo: a, cantidad: 2 }, { codigo: b, cantidad: 2 }], forma_pago: 'debito' })
      expect(res.statusCode).toBe(422)
      expect(res.json().error.code).toBe('INSUFFICIENT_STOCK')
      expect(await stockOf(a)).toBe(5)
      expect(Number((await db.query('SELECT count(*) n FROM sales')).rows[0].n)).toBe(0)
    })

    it('peso fuera de rango en un fiambre ⇒ 400', async () => {
      const f = await load(peso())
      expect((await sell({ items: [{ codigo: f, cantidad: 50 }], forma_pago: 'debito' })).statusCode).toBe(400)
      expect((await sell({ items: [{ codigo: f, cantidad: 60000 }], forma_pago: 'debito' })).statusCode).toBe(400)
    })

    it('efectivo: exige el pago y no puede ser menor al total', async () => {
      const code = await load(unit())
      const items = [{ codigo: code, cantidad: 1 }]
      const missing = await sell({ items, forma_pago: 'efectivo' })
      expect(missing.statusCode).toBe(400)
      expect(missing.json().error.details[0].field).toBe('pago_cliente')
      expect((await sell({ items, forma_pago: 'efectivo', pago_cliente: 1000 })).statusCode).toBe(400)
      expect((await sell({ items, forma_pago: 'efectivo', pago_cliente: 1500 })).json().vuelto).toBe(0)
      expect(await stockOf(code)).toBe(9)
    })

    it('pago_cliente solo corresponde al efectivo', async () => {
      const code = await load(unit())
      expect((await sell({ items: [{ codigo: code, cantidad: 1 }], forma_pago: 'debito', pago_cliente: 2000 })).statusCode).toBe(400)
    })

    it('rechaza forma de pago inválida, ítems vacíos o repetidos, cantidad inválida y producto inexistente', async () => {
      const code = await load(unit())
      expect((await sell({ items: [{ codigo: code, cantidad: 1 }], forma_pago: 'cheque' })).statusCode).toBe(400)
      expect((await sell({ items: [], forma_pago: 'debito' })).statusCode).toBe(400)
      expect((await sell({ forma_pago: 'debito' })).statusCode).toBe(400)
      expect((await sell({ items: [{ codigo: code, cantidad: 1 }, { codigo: code, cantidad: 1 }], forma_pago: 'debito' })).statusCode).toBe(400)
      expect((await sell({ items: [{ codigo: code, cantidad: 0 }], forma_pago: 'debito' })).statusCode).toBe(400)
      expect((await sell({ items: [{ codigo: code, cantidad: 1.5 }], forma_pago: 'debito' })).statusCode).toBe(400)
      expect((await sell({ items: [{ codigo: 'NOEXISTE', cantidad: 1 }], forma_pago: 'debito' })).statusCode).toBe(404)
    })

    it('las ventas no se pueden editar', async () => {
      const code = await load(unit())
      const id = (await sell({ items: [{ codigo: code, cantidad: 1 }], forma_pago: 'debito' })).json().id
      expect((await call('PATCH', `/api/v1/sales/${id}`, { forma_pago: 'efectivo' })).statusCode).toBe(404)
      expect((await call('PUT', `/api/v1/sales/${id}`, {})).statusCode).toBe(404)
    })

    it('registra la auditoría', async () => {
      const code = await load(unit())
      await sell({ items: [{ codigo: code, cantidad: 1 }], forma_pago: 'debito' })
      expect(Number((await db.query(`SELECT count(*) n FROM audit_log WHERE action='sale.create'`)).rows[0].n)).toBe(1)
    })
  })

  describe('GET /sales', () => {
    it('lista las más nuevas primero y pagina', async () => {
      const code = await load(unit({ cantidad: 20 }))
      for (let i = 0; i < 3; i++) await sell({ items: [{ codigo: code, cantidad: 1 }], forma_pago: 'debito' })
      const all = (await call('GET', '/api/v1/sales')).json()
      expect(all.total).toBe(3)
      expect(all.items.map((s: any) => s.id)).toEqual(['V-000003', 'V-000002', 'V-000001'])
      const page = (await call('GET', '/api/v1/sales?limit=1&offset=1')).json()
      expect(page.items.map((s: any) => s.id)).toEqual(['V-000002'])
    })
  })

  describe('DELETE /sales/:id', () => {
    it('borra lógicamente, devuelve el stock de los unitarios y no toca los fiambres', async () => {
      const u = await load(unit())
      const f = await load(peso())
      const id = (await sell({ items: [{ codigo: u, cantidad: 4 }, { codigo: f, cantidad: 300 }], forma_pago: 'debito' })).json().id
      expect(await stockOf(u)).toBe(6)
      const res = await call('DELETE', `/api/v1/sales/${id}`)
      expect(res.statusCode).toBe(200)
      expect(res.json()).toMatchObject({ id, unidades_devueltas: 4 })
      expect(await stockOf(u)).toBe(10)
      expect(await ledgerSum(u)).toBe(10)
      expect(await stockOf(f)).toBe(3)
      expect((await call('GET', '/api/v1/sales')).json().total).toBe(0)
      expect((await db.query('SELECT deleted_at FROM sales WHERE code=$1', [id])).rows[0].deleted_at).not.toBeNull()
    })

    it('con devolver_stock=false borra sin tocar el stock ni el libro y lo audita', async () => {
      const code = await load(unit())
      const id = (await sell({ items: [{ codigo: code, cantidad: 4 }], forma_pago: 'debito' })).json().id
      const res = await call('DELETE', `/api/v1/sales/${id}?devolver_stock=false`)
      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({ id, unidades_devueltas: 0 })
      expect(await stockOf(code)).toBe(6)
      expect(await ledgerSum(code)).toBe(6)
      expect((await db.query(`SELECT count(*)::int AS n FROM stock_entries WHERE source='sale_reversal'`)).rows[0]).toMatchObject({ n: 0 })
      expect((await db.query(`SELECT detail FROM audit_log WHERE action='sale.delete'`)).rows[0]).toMatchObject({ detail: { venta: id, devolver_stock: false } })
      expect((await call('GET', '/api/v1/sales')).json().total).toBe(0)
    })

    it('devolver_stock inválido ⇒ 400 y la venta sigue', async () => {
      const code = await load(unit())
      const id = (await sell({ items: [{ codigo: code, cantidad: 1 }], forma_pago: 'debito' })).json().id
      for (const q of ['devolver_stock=no', 'devolver_stock=', 'otro=1'])
        expect((await call('DELETE', `/api/v1/sales/${id}?${q}`)).statusCode).toBe(400)
      expect((await call('GET', '/api/v1/sales')).json().total).toBe(1)
      expect(await stockOf(code)).toBe(9)
    })

    it('no se puede borrar dos veces ni una venta inexistente', async () => {
      const code = await load(unit())
      const id = (await sell({ items: [{ codigo: code, cantidad: 1 }], forma_pago: 'debito' })).json().id
      expect((await call('DELETE', `/api/v1/sales/${id}`)).statusCode).toBe(200)
      expect((await call('DELETE', `/api/v1/sales/${id}`)).statusCode).toBe(404)
      expect((await call('DELETE', '/api/v1/sales/V-999999')).statusCode).toBe(404)
      expect(await stockOf(code)).toBe(10)
    })
  })

  describe('GET /sales/stats', () => {
    it('devuelve 30 días rellenados, totales y el top por facturación; ignora ventas borradas y viejas', async () => {
      const a = await load(unit({ nombre: 'A', precio: 100, cantidad: 50 }))
      const b = await load(unit({ nombre: 'B', precio: 1000, cantidad: 50 }))
      await sell({ items: [{ codigo: a, cantidad: 10 }, { codigo: b, cantidad: 2 }], forma_pago: 'debito' }) // 3000
      const gone = (await sell({ items: [{ codigo: b, cantidad: 5 }], forma_pago: 'debito' })).json().id
      await call('DELETE', `/api/v1/sales/${gone}`)
      const old = (await sell({ items: [{ codigo: b, cantidad: 1 }], forma_pago: 'debito' })).json().id
      await db.query(`UPDATE sales SET sold_at = now() - interval '40 days' WHERE code=$1`, [old])

      const s = (await call('GET', '/api/v1/sales/stats')).json()
      expect(s.serie).toHaveLength(30)
      expect(s).toMatchObject({ total: 3000, ventas: 1, ticket_promedio: 3000 })
      expect(s.serie.at(-1)).toMatchObject({ fecha: s.hasta, total: 3000, ventas: 1 })
      expect(s.mas_vendidos.map((p: any) => [p.nombre, p.cantidad, p.facturacion])).toEqual([['B', 2, 2000], ['A', 10, 1000]])
    })

    it('sin ventas: todo en cero', async () => {
      const s = (await call('GET', '/api/v1/sales/stats')).json()
      expect(s).toMatchObject({ total: 0, ventas: 0, ticket_promedio: 0, mas_vendidos: [] })
    })
  })

  describe('GET /sales/export', () => {
    it('exporta todo el historial (sin las borradas) como xlsx', async () => {
      const u = await load(unit())
      const f = await load(peso())
      await sell({ items: [{ codigo: u, cantidad: 2 }, { codigo: f, cantidad: 250 }], forma_pago: 'efectivo', pago_cliente: 5000 })
      const gone = (await sell({ items: [{ codigo: u, cantidad: 1 }], forma_pago: 'debito' })).json().id
      await call('DELETE', `/api/v1/sales/${gone}`)

      const res = await call('GET', '/api/v1/sales/export')
      expect(res.statusCode).toBe(200)
      expect(res.headers['content-type']).toContain('spreadsheetml')
      expect(res.headers['content-disposition']).toContain('historial-de-ventas.xlsx')
      const wb = new ExcelJS.Workbook()
      await wb.xlsx.load(res.rawPayload as any)
      const ws = wb.getWorksheet('Ventas')!
      expect(ws.rowCount).toBe(2)
      const row = ws.getRow(2)
      expect(row.getCell(1).value).toBe('V-000001')
      expect(String(row.getCell(3).value)).toContain('Queso cremoso x 2')
      expect(String(row.getCell(3).value)).toContain('Jamón cocido x 250 g')
      expect(row.getCell(5).value).toBe(4900)
      expect(row.getCell(6).value).toBe('Efectivo')
      expect(row.getCell(7).value).toBe(5000)
      expect(row.getCell(8).value).toBe(100)
    })

    it('seguridad: un producto cuyo nombre es una fórmula queda con apóstrofe (texto) en el export de ventas', async () => {
      const evil = "=cmd|' /C calc'!A0"
      const code = await load(unit({ nombre: evil }))
      expect((await sell({ items: [{ codigo: code, cantidad: 1 }], forma_pago: 'efectivo', pago_cliente: 2000 })).statusCode).toBe(200)
      const wb = new ExcelJS.Workbook()
      await wb.xlsx.load((await call('GET', '/api/v1/sales/export')).rawPayload as any)
      const row = wb.getWorksheet('Ventas')!.getRow(2)
      for (const c of [3, 4]) {
        expect(String(row.getCell(c).value).startsWith("'=cmd|")).toBe(true)
        expect(typeof row.getCell(c).value).toBe('string')
      }
    })

    it('exige autenticación', async () => {
      expect((await call('GET', '/api/v1/sales/export', undefined, {})).statusCode).toBe(401)
    })
  })
})
