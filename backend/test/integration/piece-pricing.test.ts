import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import type { Db } from '../../src/db/db.js'
import type { FakePrinter } from '../helpers/app.js'
import { buildAuthedApp } from '../helpers/auth.js'
import { resetDb } from '../helpers/reset.js'
import { uploadDryRun } from '../helpers/upload.js'
import { buildXlsx, HEADERS, pesoRow, sheet, unitRow, type Cell } from '../helpers/xlsx.js'

// Calculadora de pesables: preview, guardado de datos de pieza, venta/etiqueta 249-250 g y "nada cambia solo".
const PIECE = { peso_pieza_kg: 4, merma_pct: 10, margen_kg_pct: 40, margen_menor_250_pct: 60, margen_desde_250_pct: 30 }
const NO_PIECE = { peso_pieza_kg: null, merma_pct: null, margen_kg_pct: null, margen_menor_250_pct: null, margen_desde_250_pct: null }
const fiambre = (o: Record<string, unknown> = {}) => ({
  nombre: 'Jamón cocido', marca: 'Paladini', categoria: 'Fiambres', tipo: 'pesable',
  precio_100g: 888.89, precio_250g: 722.22, precio_costo: 20000, cantidad: 3, ...PIECE, ...o,
})
const pan = (o: Record<string, unknown> = {}) => ({
  nombre: 'Pan', marca: 'Sol', categoria: 'Pastas', tipo: 'pesable', precio: 3250, precio_costo: 25000, cantidad: 1,
  peso_pieza_kg: 10, merma_pct: 0, margen_kg_pct: 30, ...o,
})

describe('calculadora de pesables (API)', () => {
  let app: FastifyInstance, db: Db, auth: Record<string, string>, printer: FakePrinter
  beforeAll(async () => { ({ app, db, auth, printer } = await buildAuthedApp({ loginRateLimitMax: 1000 })) })
  afterAll(async () => { await app.close() })
  beforeEach(async () => { await resetDb(db); printer.jobs = [] })

  const call = (method: string, url: string, payload?: unknown, headers: Record<string, string> = auth) =>
    app.inject({ method: method as any, url: `/api/v1${url}`, payload: payload as any, headers })
  const post = (payload: unknown) => call('POST', '/products', payload)
  const create = async (payload: unknown) => { const r = await post(payload); expect(r.statusCode, r.body).toBe(200); return r.json().codigo as string }
  const patch = (code: string, body: unknown) => call('PATCH', `/products/${code}`, body)
  const patchOk = async (code: string, body: unknown) => { const r = await patch(code, body); expect(r.statusCode, r.body).toBe(200) }
  const get = async (code: string) => ((await call('GET', '/products?limit=100')).json().items as any[]).find((p) => p.codigo === code)
  const preview = (body: unknown, headers?: Record<string, string>) => call('POST', '/products/price-preview', body, headers)
  const sell = (code: string, grams: number) => call('POST', '/sales', { items: [{ codigo: code, cantidad: grams }], forma_pago: 'debito' })
  const count = async (table: string) => (await db.query<{ c: number }>(`SELECT count(*)::int c FROM ${table}`)).rows[0]!.c

  describe('POST /products/price-preview', () => {
    const body = { modalidad: 'tramos', precio_costo: 20000, ...PIECE }

    it('caso base', async () => {
      const res = await preview(body)
      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({
        modalidad: 'tramos', precio: null, precio_100g: 888.89, precio_250g: 722.22, precio_kg_referencia: 7777.78,
        costo_kg: 5555.56, faltan: [], fuera_de_rango: [],
      })
    })

    it('sin sesión o con token falso => 401', async () => {
      expect((await preview(body, {})).statusCode).toBe(401)
      expect((await preview(body, { authorization: 'Bearer falso' })).statusCode).toBe(401)
    })

    it('no escribe productos, stock ni auditoría', async () => {
      const code = await create(fiambre())
      const before = { p: (await db.query('SELECT * FROM products')).rows, e: await count('stock_entries'), a: await count('audit_log') }
      await preview({ ...body, precio_costo: 99999, codigo: undefined })
      expect({ p: (await db.query('SELECT * FROM products')).rows, e: await count('stock_entries'), a: await count('audit_log') }).toEqual(before)
      expect((await get(code)).precio_100g).toBe(888.89)
    })

    it('dato faltante no es error; formato inválido es 400 VALIDATION sin detalles internos', async () => {
      const missing = await preview({ modalidad: 'kilo' })
      expect(missing.statusCode).toBe(200)
      expect(missing.json().faltan).toEqual(['precio_costo', 'peso_pieza_kg', 'margen_kg_pct'])
      for (const bad of [{ ...body, peso_pieza_kg: 0 }, { ...body, merma_pct: 100 }, { ...body, precio_costo: "1; DROP TABLE products" }, { modalidad: 'otra' }, {}]) {
        const res = await preview(bad)
        expect(res.statusCode, JSON.stringify(bad)).toBe(400)
        expect(res.json().error?.code ?? res.json().code, res.body).toBe('VALIDATION')
        expect(res.body).not.toMatch(/at .*\.ts|node_modules|SELECT /)
      }
    })

    it('rechaza propiedades desconocidas, objetos y textos enormes', async () => {
      for (const bad of [{ ...body, extra: 1 }, { ...body, precio_costo: { a: 1 } }, { ...body, precio_costo: [1] }, { ...body, precio_costo: '1'.repeat(201) }]) {
        expect((await preview(bad)).statusCode, JSON.stringify(bad).slice(0, 80)).toBe(400)
      }
    })
  })

  describe('calcular, guardar, vender y etiquetar', () => {
    const save = async () => {
      const s = (await preview({ modalidad: 'tramos', precio_costo: 20000, ...PIECE })).json()
      return create(fiambre({ precio_100g: s.precio_100g, precio_250g: s.precio_250g }))
    }

    it('guarda el costo de la PIEZA (20000, no el costo por kilo) y los datos de pieza', async () => {
      const code = await save()
      expect(await get(code)).toMatchObject({ precio_costo: 20000, precio: null, precio_100g: 888.89, precio_250g: 722.22, ...PIECE })
      const ledger = (await db.query('SELECT unit_cost FROM stock_entries')).rows as any[]
      expect(Number(ledger[0].unit_cost)).toBe(20000)
      const suggest = (await call('GET', '/products/suggest?q=Jam')).json().items[0]
      expect(suggest).toMatchObject(PIECE)
    })

    it.each([[249, 2213.34], [250, 1805.55], [1000, 7222.2]])('vender %i g cobra %d', async (grams, total) => {
      const code = await save()
      const res = await sell(code, grams)
      expect(res.statusCode, res.body).toBe(200)
      expect(res.json().total).toBe(total)
      expect(res.json().items[0]).toMatchObject({ cantidad: grams, subtotal: total })
    })

    it.each([[249, 2213.34, 8888.9], [250, 1805.55, 7222.2], [1000, 7222.2, 7222.2]])(
      'etiqueta de %i g: preview e impresión dan %d', async (grams, total, kg) => {
        const code = await save()
        const pre = await call('POST', '/labels/preview', { codigo: code, peso_g: grams })
        expect(pre.json()).toMatchObject({ precio: total, precio_kg: kg })
        const print = await call('POST', '/labels', { codigo: code, peso_g: grams })
        expect(print.json()).toMatchObject({ precio: total, impreso: true })
        expect(printer.jobs).toHaveLength(1)
      })

    it('la venta usa el precio guardado, no el sugerido: un precio cargado a mano se respeta', async () => {
      const code = await create(fiambre({ precio_100g: 1000, precio_250g: 900 }))
      expect((await sell(code, 249)).json().total).toBe(2490)
      expect((await sell(code, 250)).json().total).toBe(2250)
    })

    it('pesable por kilo (pan): 3250/kg', async () => {
      const code = await create(pan())
      expect((await sell(code, 500)).json().total).toBe(1625)
      expect(await get(code)).toMatchObject({ precio: 3250, precio_costo: 25000, peso_pieza_kg: 10, merma_pct: 0, margen_menor_250_pct: null })
    })
  })

  describe('ningún precio ni costo cambia solo', () => {
    const money = async (code: string) => { const p = await get(code); return [p.precio_costo, p.precio_100g, p.precio_250g] }

    it('PATCH de costo no toca precios; PATCH de precios no toca costo', async () => {
      const code = await create(fiambre())
      await patchOk(code, { precio_costo: 50000 })
      expect(await money(code)).toEqual([50000, 888.89, 722.22])
      await patchOk(code, { precio_100g: 1234.56 })
      expect(await money(code)).toEqual([50000, 1234.56, 722.22])
    })

    it('PATCH de peso, merma o márgenes no toca precios ni costo', async () => {
      const code = await create(fiambre())
      await patchOk(code, { peso_pieza_kg: 2, merma_pct: 50, margen_kg_pct: 1, margen_menor_250_pct: 2, margen_desde_250_pct: 3 })
      expect(await money(code)).toEqual([20000, 888.89, 722.22])
    })

    it('suma de stock con otro costo no toca precios', async () => {
      const code = await create(fiambre())
      expect((await post(fiambre({ codigo: code, precio_costo: 31000, cantidad: 1 }))).statusCode).toBe(200)
      expect(await money(code)).toEqual([31000, 888.89, 722.22])
    })

    it('importar un costo nuevo no recalcula precios: se guardan los de la planilla', async () => {
      const code = await create(fiambre())
      await importRows(sheet(pesoRow(code, { nombre: 'Jamón cocido', marca: 'Paladini', precio_100g: 888.89, precio_250g: 722.22, precio_costo: 40000 })))
      expect(await money(code)).toEqual([40000, 888.89, 722.22])
    })
  })

  const importRows = async (rows: Cell[][]) => {
    const dry = (await uploadDryRun(app, auth, 'c.xlsx', await buildXlsx(rows))).json()
    expect(dry.canContinue, JSON.stringify(dry.errors)).toBe(true)
    const res = await call('POST', `/imports/products/${dry.batchId}/commit`)
    expect(res.statusCode, res.body).toBe(200)
    return res.json()
  }

  describe('edición parcial y suma de stock conservan datos de pieza', () => {
    it.each([['otro campo', { descripcion: 'x' }], ['nombre', { nombre: 'Jamón natural' }], ['vacío en el dato', { merma_pct: '' }], ['solo costo', { precio_costo: 1 }]])(
      'PATCH %s', async (_n, change) => {
        const code = await create(fiambre())
        await patchOk(code, change)
        expect(await get(code)).toMatchObject(PIECE)
      })

    it('PATCH de un dato de pieza conserva los otros cuatro', async () => {
      const code = await create(fiambre())
      await patchOk(code, { merma_pct: 12.5 })
      expect(await get(code)).toMatchObject({ ...PIECE, merma_pct: 12.5 })
    })

    it('carga manual de un existente sin datos de pieza (formulario actual) los conserva', async () => {
      const code = await create(fiambre())
      const { peso_pieza_kg: _a, merma_pct: _b, margen_kg_pct: _c, margen_menor_250_pct: _d, margen_desde_250_pct: _e, ...old } = fiambre({ codigo: code })
      expect((await post(old)).statusCode).toBe(200)
      expect(await get(code)).toMatchObject({ ...PIECE, stock: 6, precio_costo: 20000 })
    })

    it('null borra solo ese dato', async () => {
      const code = await create(fiambre())
      await patchOk(code, { peso_pieza_kg: null })
      expect(await get(code)).toMatchObject({ ...PIECE, peso_pieza_kg: null, precio_100g: 888.89, precio_costo: 20000 })
    })

    it('un dato inválido no modifica nada (ni stock)', async () => {
      const code = await create(fiambre())
      for (const res of [await patch(code, { merma_pct: 100, nombre: 'Otro' }), await post(fiambre({ codigo: code, peso_pieza_kg: 0 }))]) {
        expect([400, 422]).toContain(res.statusCode)
      }
      expect(await get(code)).toMatchObject({ ...PIECE, nombre: 'Jamón cocido', stock: 3 })
    })

    it('ajuste de stock y venta no tocan los datos de pieza', async () => {
      const code = await create(fiambre())
      await call('PATCH', `/products/${code}/stock`, { stock: 9 })
      await sell(code, 300)
      expect(await get(code)).toMatchObject({ ...PIECE, stock: 9, precio_costo: 20000 })
    })
  })

  describe('cambio de tipo o categoría limpia lo que no corresponde', () => {
    it('PATCH a unitario limpia los cinco y conserva el costo', async () => {
      const code = await create(fiambre())
      await patchOk(code, { tipo: 'unitario', precio: 500 })
      expect(await get(code)).toMatchObject({ ...NO_PIECE, tipo: 'unitario', precio: 500, precio_100g: null, precio_costo: 20000 })
    })

    it('PATCH a pesable por kilo limpia solo los márgenes por tramo', async () => {
      const code = await create(fiambre())
      await patchOk(code, { categoria: 'Pastas', precio: 7000 })
      expect(await get(code)).toMatchObject({ peso_pieza_kg: 4, merma_pct: 10, margen_kg_pct: 40, margen_menor_250_pct: null, margen_desde_250_pct: null })
    })

    it('carga manual como unitario limpia los datos de pieza', async () => {
      const code = await create(fiambre())
      const res = await post({ codigo: code, nombre: 'Jamón cocido', marca: 'Paladini', categoria: 'Fiambres', tipo: 'unitario', precio: 500, cantidad: 0 })
      expect(res.statusCode, res.body).toBe(200)
      expect(await get(code)).toMatchObject(NO_PIECE)
    })

    it('enviar datos de pieza a un unitario es INVALID (alta y PATCH)', async () => {
      const unit = { nombre: 'Q', marca: 'M', categoria: 'Lacteos', tipo: 'unitario', precio: 1, cantidad: 1 }
      expect((await post({ ...unit, peso_pieza_kg: 4 })).statusCode).toBeGreaterThanOrEqual(400)
      const code = await create(unit)
      expect((await patch(code, { merma_pct: 5 })).statusCode).toBeGreaterThanOrEqual(400)
      expect(await get(code)).toMatchObject(NO_PIECE)
    })

    it('PATCH sin sesión => 401 y no cambia', async () => {
      const code = await create(fiambre())
      expect((await call('PATCH', `/products/${code}`, { merma_pct: 1 }, {})).statusCode).toBe(401)
      expect((await get(code)).merma_pct).toBe(10)
    })
  })

  describe('importación y exportación Excel', () => {
    const row = (code: string, o = {}) => pesoRow(code, { nombre: 'Jamón cocido', marca: 'Paladini', precio_100g: 900, precio_250g: 750, precio_costo: 20000, ...o })

    it.each([['costo nuevo', 33000, 33000], ['costo vacío', null, 20000]])('%s conserva peso, merma y porcentajes', async (_n, cell, expected) => {
      const code = await create(fiambre())
      const r = await importRows(sheet(row(code, { precio_costo: cell })))
      expect(r).toMatchObject({ updated: 1, created: 0 })
      expect(await get(code)).toMatchObject({ ...PIECE, precio_costo: expected, precio_100g: 900, stock: 5 })
    })

    it('sin la columna costo también conserva', async () => {
      const code = await create(fiambre())
      const i = HEADERS.indexOf('precio_costo')
      const strip = (r: Cell[]) => r.filter((_, k) => k !== i)
      await importRows([strip(HEADERS), strip(row(code))])
      expect(await get(code)).toMatchObject({ ...PIECE, precio_costo: 20000 })
    })

    it('lote mixto: cada fila conserva lo suyo; los nuevos quedan sin datos de pieza', async () => {
      const a = await create(fiambre())
      const b = await create(pan())
      await importRows(sheet(
        row(a),
        unitRow(b, { nombre: 'Pan', marca: 'Sol', categoria: 'Pastas', tipo: 'pesable', precio: 4000, precio_costo: 26000 }),
        row('N1', { nombre: 'Nuevo' }),
      ))
      expect(await get(a)).toMatchObject(PIECE)
      expect(await get(b)).toMatchObject({ peso_pieza_kg: 10, merma_pct: 0, margen_kg_pct: 30, precio: 4000, precio_costo: 26000 })
      expect(await get('N1')).toMatchObject(NO_PIECE)
    })

    it('paso a unitario por Excel limpia los datos de pieza', async () => {
      const code = await create(fiambre())
      await importRows(sheet(unitRow(code, { nombre: 'Jamón cocido', marca: 'Paladini', categoria: 'Fiambres', precio: 500 })))
      expect(await get(code)).toMatchObject({ ...NO_PIECE, tipo: 'unitario' })
    })

    it('paso de tramos a por kilo por Excel limpia solo los márgenes por tramo', async () => {
      const code = await create(fiambre())
      await importRows(sheet(unitRow(code, { nombre: 'Jamón cocido', marca: 'Paladini', categoria: 'Pastas', tipo: 'pesable', precio: 7000 })))
      expect(await get(code)).toMatchObject({ peso_pieza_kg: 4, merma_pct: 10, margen_kg_pct: 40, margen_menor_250_pct: null, margen_desde_250_pct: null })
    })

    it('ida y vuelta exportar/reimportar conserva datos de pieza, costo y precios', async () => {
      const code = await create(fiambre())
      const exp = await call('GET', '/imports/products/export')
      const d = (await uploadDryRun(app, auth, 'e.xlsx', exp.rawPayload)).json()
      expect(d.errors).toEqual([])
      expect((await call('POST', `/imports/products/${d.batchId}/commit`)).statusCode).toBe(200)
      expect(await get(code)).toMatchObject({ ...PIECE, precio_costo: 20000, precio_100g: 888.89, precio_250g: 722.22 })
    })
  })
})
