import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import ExcelJS from 'exceljs'
import type { Db } from '../../src/db/db.js'
import { buildAuthedApp } from '../helpers/auth.js'
import { resetDb } from '../helpers/reset.js'
import { buildXlsx, HEADERS, pesoRow, sheet, unitRow, type Cell } from '../helpers/xlsx.js'
import { uploadDryRun } from '../helpers/upload.js'

// Costo (precio_costo) OPCIONAL: vacío => NULL (nuevo) / conserva (existente); "-" => NULL / borra; negativo o texto => INVALID.
const unit = (o: Record<string, unknown> = {}) => ({
  nombre: 'Queso cremoso', marca: 'La Serenísima', categoria: 'Lacteos', tipo: 'unitario', precio: 1500, precio_costo: 900, cantidad: 10, ...o,
})
const peso = (o: Record<string, unknown> = {}) => ({
  nombre: 'Jamón cocido', marca: 'Paladini', categoria: 'Fiambres', tipo: 'pesable', precio_100g: 800, precio_250g: 1900, precio_costo: 5000, cantidad: 3, ...o,
})
const noCost = <T extends Record<string, unknown>>(o: T) => { const { precio_costo: _c, ...rest } = o; return rest }

describe('costo opcional', () => {
  let app: FastifyInstance, db: Db, auth: Record<string, string>
  beforeAll(async () => { ({ app, db, auth } = await buildAuthedApp({ loginRateLimitMax: 1000, importMaxRows: 1000 })) })
  afterAll(async () => { await app.close() })
  beforeEach(async () => { await resetDb(db) })

  const call = (method: string, url: string, payload?: unknown, headers = auth) => app.inject({ method: method as any, url, payload: payload as any, headers })
  const post = (payload: unknown) => call('POST', '/api/v1/products', payload)
  const row = async (code: string) => (await db.query('SELECT * FROM products WHERE code=$1', [code])).rows[0]
  const cost = async (code: string) => { const c = (await row(code)).cost_price; return c === null ? null : Number(c) }
  const entries = async (code: string) => (await db.query(
    'SELECT e.* FROM stock_entries e JOIN products p ON p.id=e.product_id WHERE p.code=$1 ORDER BY e.id', [code])).rows
  const dry = async (rows: Cell[][]) => uploadDryRun(app, auth, 'carga.xlsx', await buildXlsx(rows))
  const commit = (id: string) => call('POST', `/api/v1/imports/products/${id}/commit`)
  const importRows = async (rows: Cell[][]) => { const d = (await dry(rows)).json(); expect(d.canContinue, JSON.stringify(d.errors)).toBe(true); const r = await commit(d.batchId); expect(r.statusCode).toBe(200); return r }
  const suggest = async (q: string) => (await call('GET', `/api/v1/products/suggest?q=${encodeURIComponent(q)}`)).json().items as any[]

  describe('alta manual', () => {
    it.each([['ausente', undefined], ['cadena vacía', ''], ['espacios', '   ']])('sin costo (%s) => 200 y se guarda NULL (no 0)', async (_n, v) => {
      const res = await post(v === undefined ? noCost(unit()) : unit({ precio_costo: v }))
      expect(res.statusCode).toBe(200)
      const { codigo } = res.json()
      expect(await cost(codigo)).toBeNull()
      const e = await entries(codigo)
      expect(e).toHaveLength(1)
      expect(e[0].unit_cost).toBeNull()
    })

    it('un pesable sin costo también se crea', async () => {
      const res = await post(noCost(peso()))
      expect(res.statusCode).toBe(200)
      expect(await cost(res.json().codigo)).toBeNull()
    })

    it('un guion ("-") en un producto nuevo => NULL', async () => {
      const { codigo } = (await post(unit({ precio_costo: '-' }))).json()
      expect(await cost(codigo)).toBeNull()
      expect((await entries(codigo))[0].unit_cost).toBeNull()
    })

    it('costo 0 es válido y se guarda como 0 (distinto de sin costo)', async () => {
      const { codigo } = (await post(unit({ precio_costo: 0 }))).json()
      expect(await cost(codigo)).toBe(0)
    })

    it.each([-1, '-5', 'abc', '--', '1,5x', 1e15])('costo inválido (%j) => 400/422 INVALID de precio_costo y no se guarda nada', async (v) => {
      const res = await post(unit({ precio_costo: v }))
      expect([400, 422]).toContain(res.statusCode)
      expect(JSON.stringify(res.json())).toContain('precio_costo')
      expect((await db.query('SELECT count(*)::int c FROM products')).rows[0].c).toBe(0)
      expect((await db.query('SELECT count(*)::int c FROM stock_entries')).rows[0].c).toBe(0)
    })

    it('las demás obligatorias siguen exigiéndose aunque falte el costo', async () => {
      const res = await post(noCost(unit({ nombre: undefined })))
      expect([400, 422]).toContain(res.statusCode)
      expect(JSON.stringify(res.json())).toContain('nombre')
    })
  })

  describe('producto existente (con codigo)', () => {
    it('costo vacío o ausente CONSERVA el costo previo', async () => {
      const { codigo } = (await post(unit())).json()
      expect((await post(noCost(unit({ codigo, cantidad: 2 })))).statusCode).toBe(200)
      expect(await cost(codigo)).toBe(900)
      expect((await post(unit({ codigo, cantidad: 2, precio_costo: '' }))).statusCode).toBe(200)
      expect(await cost(codigo)).toBe(900)
    })

    it('un guion BORRA el costo (queda NULL) y el stock se suma igual', async () => {
      const { codigo } = (await post(unit())).json()
      const res = await post(unit({ codigo, cantidad: 5, precio_costo: '-' }))
      expect(res.statusCode).toBe(200)
      expect(res.json()).toMatchObject({ stock: 15 })
      expect(await cost(codigo)).toBeNull()
    })

    it('un costo numérico lo reemplaza; uno inválido falla sin modificar nada', async () => {
      const { codigo } = (await post(unit())).json()
      expect((await post(unit({ codigo, cantidad: 0, precio_costo: 1100 }))).statusCode).toBe(200)
      expect(await cost(codigo)).toBe(1100)
      const bad = await post(unit({ codigo, cantidad: 7, precio_costo: -3 }))
      expect([400, 422]).toContain(bad.statusCode)
      expect(await cost(codigo)).toBe(1100)
      expect((await row(codigo)).stock).toBe(10)
    })

    it('PATCH: "-" borra el costo; editar otro campo lo conserva; negativo falla', async () => {
      const { codigo } = (await post(unit())).json()
      expect((await call('PATCH', `/api/v1/products/${codigo}`, { precio: 1600 })).statusCode).toBe(200)
      expect(await cost(codigo)).toBe(900)
      expect((await call('PATCH', `/api/v1/products/${codigo}`, { precio_costo: -1 })).statusCode).toBeGreaterThanOrEqual(400)
      expect(await cost(codigo)).toBe(900)
      expect((await call('PATCH', `/api/v1/products/${codigo}`, { precio_costo: '-' })).statusCode).toBe(200)
      expect(await cost(codigo)).toBeNull()
    })
  })

  describe('salida de la API', () => {
    it('precio_costo es null (nunca 0) cuando no hay costo, en listado y sugerencias; número cuando lo hay', async () => {
      await post(noCost(unit({ nombre: 'Sin costo' })))
      await post(unit({ nombre: 'Con costo', precio_costo: 0 }))
      await post(unit({ nombre: 'Con costo 2', precio_costo: 250.5 }))
      const items = (await call('GET', '/api/v1/products')).json().items as any[]
      const by = Object.fromEntries(items.map((i) => [i.nombre, i.precio_costo]))
      expect(by).toEqual({ 'Sin costo': null, 'Con costo': 0, 'Con costo 2': 250.5 })
      expect((await suggest('Sin costo'))[0].precio_costo).toBeNull()
    })
  })

  describe('importación Excel', () => {
    const errs = (b: any) => b.errors as { row: number; field: string; code: string }[]

    it('dry-run: celdas de costo vacías o con "-" no generan error', async () => {
      const b = (await dry(sheet(unitRow('A1', { precio_costo: null }), unitRow('A2', { precio_costo: '-' }), pesoRow('B1', { precio_costo: ' - ' }), pesoRow('B2', { precio_costo: null })))).json()
      expect(b.errors).toEqual([])
      expect(b.canContinue).toBe(true)
      expect(b.summary).toMatchObject({ totalRows: 4, errorRows: 0, newProducts: 4 })
    })

    it('dry-run: la columna "costo" puede faltar por completo', async () => {
      const idx = HEADERS.indexOf('precio_costo')
      const hdr = HEADERS.filter((_, i) => i !== idx)
      const strip = (r: Cell[]) => r.filter((_, i) => i !== idx)
      const res = await dry([hdr, strip(unitRow('A1')), strip(pesoRow('B1'))])
      expect(res.statusCode).toBe(200)
      expect(res.json().errors).toEqual([])
      expect(res.json().canContinue).toBe(true)
    })

    it('dry-run: costo negativo o texto => error INVALID en esa fila y campo precio_costo', async () => {
      const b = (await dry(sheet(unitRow('A1', { precio_costo: -5 }), unitRow('A2', { precio_costo: 'abc' }), unitRow('A3', { precio_costo: 0 }), unitRow('A4')))).json()
      expect(b.canContinue).toBe(false)
      expect(errs(b)).toEqual([
        expect.objectContaining({ row: 2, field: 'precio_costo', code: 'INVALID' }),
        expect.objectContaining({ row: 3, field: 'precio_costo', code: 'INVALID' }),
      ])
    })

    it('commit: producto nuevo con celda vacía o "-" queda con NULL; sin columna también', async () => {
      await importRows(sheet(unitRow('A1', { precio_costo: null }), unitRow('A2', { precio_costo: '-' }), unitRow('A3', { precio_costo: 0 }), unitRow('A4', { precio_costo: 123.45 })))
      expect(await cost('A1')).toBeNull()
      expect(await cost('A2')).toBeNull()
      expect(await cost('A3')).toBe(0)
      expect(await cost('A4')).toBe(123.45)
      expect((await entries('A1'))[0].unit_cost).toBeNull()
      expect(Number((await entries('A4'))[0].unit_cost)).toBe(123.45)
    })

    it('commit: existente con celda vacía CONSERVA el costo; con "-" lo BORRA; con número lo reemplaza', async () => {
      for (const c of ['A1', 'A2', 'A3']) await db.query(
        `INSERT INTO products (code,name,brand,name_key,brand_key,kind,price_unit,cost_price,stock,is_offer) VALUES ($1,$2,'marca',$3,'marca','unitario',100,50,10,false)`,
        [c, `Producto ${c}`, `producto ${c.toLowerCase()}`])
      await importRows(sheet(
        unitRow('A1', { nombre: 'Producto A1', marca: 'marca', precio_costo: null }),
        unitRow('A2', { nombre: 'Producto A2', marca: 'marca', precio_costo: '-' }),
        unitRow('A3', { nombre: 'Producto A3', marca: 'marca', precio_costo: 77 }),
      ))
      expect(await cost('A1')).toBe(50)
      expect(await cost('A2')).toBeNull()
      expect(await cost('A3')).toBe(77)
      expect((await row('A1')).stock).toBe(15)
    })

    it('commit sin la columna costo: nuevos NULL y existentes conservan', async () => {
      await db.query(`INSERT INTO products (code,name,brand,name_key,brand_key,kind,price_unit,cost_price,stock,is_offer) VALUES ('E1','Producto E1','marca','producto e1','marca','unitario',100,50,1,false)`)
      const idx = HEADERS.indexOf('precio_costo')
      const strip = (r: Cell[]) => r.filter((_, i) => i !== idx)
      await importRows([HEADERS.filter((_, i) => i !== idx), strip(unitRow('E1', { nombre: 'Producto E1', marca: 'marca' })), strip(unitRow('N1'))])
      expect(await cost('E1')).toBe(50)
      expect(await cost('N1')).toBeNull()
    })
  })

  describe('exportación', () => {
    it('costo NULL => celda vacía (no 0 ni "-"); costo 0 y numérico se exportan', async () => {
      await post(noCost(unit({ nombre: 'Sin costo' })))
      await post(unit({ nombre: 'Cero', precio_costo: 0 }))
      await post(unit({ nombre: 'Con costo', precio_costo: 321.5 }))
      const res = await call('GET', '/api/v1/imports/products/export')
      expect(res.statusCode).toBe(200)
      const wb = new ExcelJS.Workbook(); await wb.xlsx.load(res.rawPayload as any)
      const ws = wb.getWorksheet('Productos')!
      const col = ((ws.getRow(1).values as string[]).slice(1)).indexOf('costo') + 1
      expect(col).toBeGreaterThan(0)
      const byName: Record<string, unknown> = {}
      ws.eachRow((r, n) => { if (n > 1) byName[String(r.getCell(2).value)] = r.getCell(col).value })
      expect(byName['Sin costo'] ?? null).toBeNull()
      expect(byName['Cero']).toBe(0)
      expect(byName['Con costo']).toBe(321.5)
    })

    it('ida y vuelta: exportar y reimportar un producto sin costo no inventa un costo', async () => {
      await post(noCost(unit({ nombre: 'Sin costo' })))
      const exp = await call('GET', '/api/v1/imports/products/export')
      const d = (await uploadDryRun(app, auth, 'e.xlsx', exp.rawPayload)).json()
      expect(d.errors).toEqual([])
      expect((await commit(d.batchId)).statusCode).toBe(200)
      expect((await db.query('SELECT cost_price FROM products')).rows).toEqual([{ cost_price: null }])
    })
  })

  describe('ventas, reversión y ajustes de productos sin costo', () => {
    it('vender y borrar la venta de un unitario sin costo funciona y el libro guarda unit_cost NULL', async () => {
      const code = (await post(noCost(unit()))).json().codigo
      const sale = await call('POST', '/api/v1/sales', { items: [{ codigo: code, cantidad: 3 }], forma_pago: 'transferencia' })
      expect(sale.statusCode).toBe(200)
      expect(sale.json().total).toBe(4500)
      expect((await row(code)).stock).toBe(7)
      const sold = await db.query(`SELECT unit_cost FROM stock_entries WHERE source='sale'`)
      expect(sold.rows).toEqual([{ unit_cost: null }])
      const del = await call('DELETE', `/api/v1/sales/${sale.json().id}`)
      expect(del.statusCode).toBe(200)
      expect((await row(code)).stock).toBe(10)
      expect((await db.query('SELECT unit_cost FROM stock_entries WHERE unit_cost IS NOT NULL')).rows).toEqual([])
      expect(await cost(code)).toBeNull()
    })

    it('venta de un fiambre sin costo, ajuste de stock y reducir stock no rompen', async () => {
      const f = (await post(noCost(peso()))).json().codigo
      expect((await call('POST', '/api/v1/sales', { items: [{ codigo: f, cantidad: 300 }], forma_pago: 'debito' })).statusCode).toBe(200)
      expect((await call('PATCH', `/api/v1/products/${f}/stock`, { stock: 6 })).statusCode).toBe(200)
      expect((await call('POST', `/api/v1/products/${f}/reduce-stock`)).statusCode).toBe(200)
      expect((await row(f)).stock).toBe(5)
      expect((await db.query(`SELECT unit_cost FROM stock_entries WHERE source IN ('adjustment','whole_unit')`)).rows).toEqual([{ unit_cost: null }, { unit_cost: null }])
    })

    it('el ajuste de un producto CON costo sigue copiando su costo al libro', async () => {
      const f = (await post(peso())).json().codigo
      await call('PATCH', `/api/v1/products/${f}/stock`, { stock: 6 })
      expect(Number((await db.query(`SELECT unit_cost FROM stock_entries WHERE source='adjustment'`)).rows[0].unit_cost)).toBe(5000)
    })

    it('la restricción CHECK (>= 0) se mantiene en la base', async () => {
      const code = (await post(unit())).json().codigo
      await expect(db.query('UPDATE products SET cost_price=-1 WHERE code=$1', [code])).rejects.toThrow()
      await expect(db.query('UPDATE stock_entries SET unit_cost=-1')).rejects.toThrow()
    })
  })
})
