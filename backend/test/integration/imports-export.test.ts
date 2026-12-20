import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import type { Db } from '../../src/db/db.js'
import { buildTemplate } from '../../src/excel/template.js'
import { parseProductsFile } from '../../src/excel/parse.js'
import { buildAuthedApp } from '../helpers/auth.js'
import { resetDb } from '../helpers/reset.js'
import { SEED_CATEGORIES } from '../helpers/categories.js'
import { uploadDryRun } from '../helpers/upload.js'
import { buildXlsx, sheet, unitRow } from '../helpers/xlsx.js'

const URL = '/api/v1/imports/products/export'
const EXPECTED_HEADERS = ['codigo', 'nombre', 'marca', 'categoria', 'tipo', 'descripcion', 'precio', 'precio_100g', 'precio_250g', 'costo', 'cantidad', 'distribuidor', 'es_oferta']

describe('GET /imports/products/export', () => {
  let app: FastifyInstance, db: Db, auth: Record<string, string>
  beforeAll(async () => { ({ app, db, auth } = await buildAuthedApp({ loginRateLimitMax: 1000, importMaxRows: 1000 })) })
  afterAll(async () => { await app.close() })
  beforeEach(async () => { await resetDb(db) })

  const key = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const catId = async (name: string) => {
    const found = (await db.query('SELECT id FROM categories WHERE name = $1', [name])).rows[0]
    if (found) return found.id as number
    const res = await app.inject({ method: 'POST', url: '/api/v1/categories', headers: auth, payload: { nombre: name } })
    expect(res.statusCode).toBe(201)
    return res.json().id as number
  }
  interface P { code: string; name: string; brand: string; cat: string; kind?: 'unitario' | 'pesable'; unit?: number | null; p100?: number | null; p250?: number | null
    cost?: number | null; stock?: number; offer?: boolean; deleted?: boolean; desc?: string | null; dist?: string | null }
  const add = async (p: P) => {
    const kind = p.kind ?? 'unitario'
    let distId: number | null = null
    if (p.dist) distId = (await db.query(`INSERT INTO distributors (name, name_key) VALUES ($1,$2) ON CONFLICT (name_key) DO UPDATE SET name=EXCLUDED.name RETURNING id`, [p.dist, key(p.dist)])).rows[0].id
    const { rows } = await db.query(
      `INSERT INTO products (code,name,brand,name_key,brand_key,kind,price_unit,price_100g,price_250g,cost_price,stock,is_offer,deleted_at,category_id,description)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
      [p.code, p.name, p.brand, key(p.name), key(p.brand), kind, p.unit === undefined ? (kind === 'unitario' ? 100 : null) : p.unit, p.p100 ?? null, p.p250 ?? null,
        p.cost === undefined ? 50 : p.cost, p.stock ?? 3, p.offer ?? false, p.deleted ? new Date() : null, await catId(p.cat), p.desc ?? null])
    if (distId) await db.query(`INSERT INTO stock_entries (product_id, distributor_id, delta, unit_cost, source) VALUES ($1,$2,$3,$4,'manual')`, [rows[0].id, distId, p.stock ?? 3, p.cost === undefined ? 50 : p.cost])
  }
  const get = (headers = auth) => app.inject({ method: 'GET', url: URL, headers })
  const load = async (buf: Buffer) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf as any); return wb }
  const dataRows = async (buf: Buffer) => {
    const ws = (await load(buf)).getWorksheet('Productos')!
    const out: Record<string, any>[] = []
    ws.eachRow((row, n) => { if (n > 1) out.push(Object.fromEntries(EXPECTED_HEADERS.map((h, i) => [h, row.getCell(i + 1).value]))) })
    return out
  }
  const blank = (v: unknown) => v === null || v === undefined || v === ''

  it('exige autenticación', async () => {
    expect((await get({})).statusCode).toBe(401)
  })

  it('headers HTTP: xlsx, attachment y nombre productos-AAAA-MM-DD.xlsx', async () => {
    const res = await get()
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('spreadsheetml')
    expect(res.headers['content-disposition']).toMatch(/^attachment;/)
    expect(res.headers['content-disposition']).toMatch(/filename="?productos-\d{4}-\d{2}-\d{2}\.xlsx"?/)
  })

  it('catálogo vacío: xlsx válido solo con encabezados', async () => {
    const res = await get()
    const wb = await load(res.rawPayload)
    const ws = wb.getWorksheet('Productos')!
    expect((ws.getRow(1).values as string[]).slice(1)).toEqual(EXPECTED_HEADERS)
    expect(await dataRows(res.rawPayload)).toEqual([])
  })

  it('mismos encabezados y orden que la plantilla (hoja Productos, 13 columnas)', async () => {
    const tpl = await load(await buildTemplate(SEED_CATEGORIES))
    const tplHeader = (tpl.getWorksheet('Productos')!.getRow(1).values as string[]).slice(1)
    await add({ code: 'A1', name: 'X', brand: 'Y', cat: 'Lacteos' })
    const exp = await load((await get()).rawPayload)
    const expHeader = (exp.getWorksheet('Productos')!.getRow(1).values as string[]).slice(1)
    expect(expHeader).toEqual(tplHeader)
    expect(expHeader).toHaveLength(13)
    expect(exp.worksheets[0]!.name).toBe('Productos')
  })

  it('ordena por categoría (sin tildes/mayúsculas), luego nombre, luego marca', async () => {
    await add({ code: 'P1', name: 'Zapallo', brand: 'B', cat: 'Lacteos' })
    await add({ code: 'P2', name: 'arroz', brand: 'Zeta', cat: 'Lacteos' })
    await add({ code: 'P3', name: 'Arroz', brand: 'Alfa', cat: 'Lacteos', offer: true })
    await add({ code: 'P4', name: 'Té', brand: 'M', cat: 'zeta cat' })
    await add({ code: 'P5', name: 'Yerba', brand: 'M', cat: 'Árboles' })
    await add({ code: 'P6', name: 'Agua', brand: 'M', cat: 'Bebidas' })
    await add({ code: 'P7', name: 'Éclair', brand: 'M', cat: 'Lacteos' })
    await add({ code: 'P8', name: 'Eclair', brand: 'A', cat: 'Lacteos' })
    const rows = await dataRows((await get()).rawPayload)
    expect(rows.map((r) => r.codigo)).toEqual(['P5', 'P6', 'P3', 'P2', 'P8', 'P7', 'P1', 'P4'])
    expect(rows.map((r) => r.categoria)).toEqual(['Árboles', 'Bebidas', 'Lacteos', 'Lacteos', 'Lacteos', 'Lacteos', 'Lacteos', 'zeta cat'])
  })

  it('excluye los productos eliminados', async () => {
    await add({ code: 'A1', name: 'Activo', brand: 'M', cat: 'Lacteos' })
    await add({ code: 'D1', name: 'Borrado', brand: 'M', cat: 'Lacteos', deleted: true })
    const rows = await dataRows((await get()).rawPayload)
    expect(rows.map((r) => r.codigo)).toEqual(['A1'])
  })

  it('precios correctos: pesable por kilo, pesable por tramos y unitario; es_oferta y distribuidor', async () => {
    await add({ code: 'U1', name: 'Queso', brand: 'M', cat: 'Lacteos', unit: 1500.5, cost: 900, stock: 10, desc: 'Cremoso', dist: 'Distribuidora Sur' })
    await add({ code: 'K1', name: 'Pan', brand: 'M', cat: 'Pastas', kind: 'pesable', unit: 4500, cost: 2500, stock: 8, offer: true })
    await add({ code: 'F1', name: 'Jamón', brand: 'M', cat: 'Fiambres', kind: 'pesable', unit: null, p100: 800, p250: 1900, cost: 5000, stock: 3 })
    const rows = await dataRows((await get()).rawPayload)
    const by = Object.fromEntries(rows.map((r) => [r.codigo, r]))
    expect(by.F1).toMatchObject({ nombre: 'Jamón', categoria: 'Fiambres', tipo: 'Pesable', precio_100g: 800, precio_250g: 1900, costo: 5000, cantidad: 3, es_oferta: false })
    expect(blank(by.F1.precio)).toBe(true)
    expect(blank(by.F1.distribuidor)).toBe(true)
    expect(by.K1).toMatchObject({ tipo: 'Pesable', precio: 4500, costo: 2500, cantidad: 8, es_oferta: true })
    expect(blank(by.K1.precio_100g) && blank(by.K1.precio_250g)).toBe(true)
    expect(by.U1).toMatchObject({ tipo: 'Unitario', precio: 1500.5, costo: 900, cantidad: 10, descripcion: 'Cremoso', distribuidor: 'Distribuidora Sur', es_oferta: false })
    expect(blank(by.U1.precio_100g) && blank(by.U1.precio_250g)).toBe(true)
    expect(blank(by.K1.descripcion)).toBe(true)
  })

  it('costo NULL => celda de costo vacía (no 0 ni "-"); el resto de la fila se exporta normal', async () => {
    await add({ code: 'N1', name: 'Sin costo', brand: 'M', cat: 'Lacteos', unit: 100, cost: null, stock: 4, dist: 'Sur' })
    await add({ code: 'Z1', name: 'Costo cero', brand: 'M', cat: 'Lacteos', unit: 100, cost: 0, stock: 1 })
    const by = Object.fromEntries((await dataRows((await get()).rawPayload)).map((r) => [r.codigo, r]))
    expect(blank(by.N1.costo)).toBe(true)
    expect(by.N1).toMatchObject({ nombre: 'Sin costo', precio: 100, cantidad: 4 })
    expect(by.Z1.costo).toBe(0)
  })

  it('ida y vuelta con costo NULL: dry-run sin errores', async () => {
    await add({ code: 'N1', name: 'Sin costo', brand: 'M', cat: 'Lacteos', unit: 100, cost: null, stock: 4 })
    const res = await uploadDryRun(app, auth, 'productos.xlsx', (await get()).rawPayload)
    expect(res.json().errors).toEqual([])
    expect(res.json().canContinue).toBe(true)
  })

  it('ida y vuelta: el archivo exportado pasa parseProductsFile y el dry-run sin errores ni cambios inesperados', async () => {
    await add({ code: 'U1', name: 'Queso', brand: 'M', cat: 'Lacteos', unit: 1500, cost: 900, stock: 10, desc: 'Cremoso', dist: 'Sur' })
    await add({ code: 'K1', name: 'Pan', brand: 'M', cat: 'Pastas', kind: 'pesable', unit: 4500, cost: 2500, stock: 8, offer: true })
    await add({ code: 'F1', name: 'Jamón', brand: 'M', cat: 'Fiambres', kind: 'pesable', unit: null, p100: 800, p250: 1900, cost: 5000, stock: 3 })
    const buf = (await get()).rawPayload
    const parsed = await parseProductsFile(buf, { maxRows: 1000 })
    expect(parsed.rows).toHaveLength(3)
    const res = await uploadDryRun(app, auth, 'productos.xlsx', buf)
    expect(res.statusCode).toBe(200)
    const b = res.json()
    expect(b.errors).toEqual([])
    expect(b.canContinue).toBe(true)
    expect(b.summary).toMatchObject({ totalRows: 3, newProducts: 0, existingProducts: 3, codesToGenerate: 0, errorRows: 0 })
    // Todos los warnings son del tipo "código existente" (se modificarían los mismos productos); ninguno inesperado.
    expect(b.warnings.every((w: any) => w.code === 'EXISTING_CODE')).toBe(true)
    expect(b.warnings).toHaveLength(3)
  })

  it('seguridad: nombre/marca/descripcion que empiezan con = + - @ no quedan como fórmula', async () => {
    const evil = ['=HYPERLINK("http://x","y")', '+1+1', '-2+3', '@SUM(1)']
    for (const [i, v] of evil.entries()) await add({ code: `E${i}`, name: v, brand: v, cat: 'Lacteos', desc: v })
    const buf = (await get()).rawPayload
    const wb = await load(buf)
    wb.getWorksheet('Productos')!.eachRow((row, n) => {
      if (n === 1) return
      for (const c of [2, 3, 6]) {
        const cell = row.getCell(c)
        expect(cell.type).not.toBe(ExcelJS.ValueType.Formula)
        expect(typeof cell.value).toBe('string')
      }
    })
    const zip = await JSZip.loadAsync(buf)
    for (const name of Object.keys(zip.files).filter((n) => /xl\/worksheets\/sheet\d+\.xml$/.test(n))) {
      expect(await zip.file(name)!.async('string')).not.toMatch(/<f[ >]/)
    }
  })
  it('texto preservado: valores que empiezan con = + - @ vuelven idénticos y se reimportan sin cambios', async () => {
    const evil = ['=HYPERLINK("http://x","y")', '+1+1', '-2+3', '@SUM(1)']
    for (const [i, v] of evil.entries()) await add({ code: `E${i}`, name: v, brand: v, cat: 'Lacteos', desc: v })
    const buf = (await get()).rawPayload
    const rows = await dataRows(buf)
    expect(rows).toHaveLength(4)
    for (const r of rows) {
      expect(evil).toContain(r.nombre)
      expect(r.marca).toBe(r.nombre)
      expect(r.descripcion).toBe(r.nombre)
    }
    const parsed = await parseProductsFile(buf, { maxRows: 1000 })
    for (const pr of parsed.rows) expect(evil).toContain(pr.raw.nombre)
  })

  it('reimporta sin errores valores que empiezan con = + - @', async () => {
    const evil = ['=HYPERLINK("http://x","y")', '+1+1', '-2+3', '@SUM(1)']
    for (const [i, v] of evil.entries()) await add({ code: `E${i}`, name: v, brand: v, cat: 'Lacteos', desc: v })
    const buf = (await get()).rawPayload
    const b = (await uploadDryRun(app, auth, 'productos.xlsx', buf)).json()
    expect(b.errors).toEqual([])
    expect(b.summary).toMatchObject({ newProducts: 0, existingProducts: 4, errorRows: 0 })
    expect(b.warnings.every((w: any) => w.code === 'EXISTING_CODE')).toBe(true)
  })

  it('seguridad SQL: un nombre con comillas/DROP TABLE se guarda y se lee como texto literal (alta manual y carga masiva)', async () => {
    const sqli = "x'); DROP TABLE products;--"
    const manual = await app.inject({ method: 'POST', url: '/api/v1/products', headers: auth, payload: {
      nombre: sqli, marca: sqli, descripcion: sqli, categoria: 'Lacteos', tipo: 'unitario', precio: 100, precio_costo: 50, cantidad: 1, distribuidor: sqli } })
    expect(manual.statusCode).toBe(200)
    const bulk = `y'); DROP TABLE products;--`
    const up = (await uploadDryRun(app, auth, 'p.xlsx', await buildXlsx(sheet(unitRow('', { nombre: bulk, marca: bulk, descripcion: bulk, distribuidor: bulk }))))).json()
    expect(up.canContinue).toBe(true)
    const commit = await app.inject({ method: 'POST', url: `/api/v1/imports/products/${up.batchId}/commit`, headers: auth })
    expect(commit.statusCode).toBe(200)
    const { rows } = await db.query('SELECT name, brand, description FROM products ORDER BY id')
    expect(rows).toEqual([{ name: sqli, brand: sqli, description: sqli }, { name: bulk, brand: bulk, description: bulk }])
    const search = await app.inject({ method: 'GET', url: `/api/v1/products/suggest?q=${encodeURIComponent("'); drop")}`, headers: auth })
    expect(search.statusCode).toBe(200)
    expect(search.json().items.map((i: any) => i.nombre)).toEqual(expect.arrayContaining([sqli, bulk]))
    expect(Number((await db.query('SELECT count(*) n FROM products')).rows[0].n)).toBe(2)
    // El export conserva el texto idéntico (reimportable).
    const exported = await dataRows((await get()).rawPayload)
    expect(exported.map((r) => r.nombre).sort()).toEqual([sqli, bulk].sort())
  })

  it('seguridad fórmulas: =cmd|... se conserva idéntico y como cadena en el export de productos', async () => {
    const evil = "=cmd|' /C calc'!A0"
    await add({ code: 'E1', name: evil, brand: evil, cat: 'Lacteos', desc: evil, dist: evil })
    const buf = (await get()).rawPayload
    const r = (await dataRows(buf))[0]!
    expect([r.nombre, r.marca, r.descripcion, r.distribuidor]).toEqual([evil, evil, evil, evil])
    const zip = await JSZip.loadAsync(buf)
    for (const name of Object.keys(zip.files).filter((n) => /xl\/worksheets\/sheet\d+\.xml$/.test(n))) {
      expect(await zip.file(name)!.async('string')).not.toMatch(/<f[ >]/)
    }
  })

  it('volumen: más de 1000 productos mantienen orden, validaciones hasta la última fila y parseo', async () => {
    const n = 1100
    await db.query(
      `INSERT INTO products (code,name,brand,name_key,brand_key,kind,price_unit,cost_price,stock,is_offer,category_id)
       SELECT 'V' || lpad(g::text, 5, '0'), 'Prod ' || lpad(g::text, 5, '0'), 'm', 'prod ' || lpad(g::text, 5, '0'), 'm', 'unitario', 100, 50, 1, false,
              CASE WHEN g % 2 = 0 THEN 2 ELSE 5 END
       FROM generate_series(1, $1::int) g`, [n])
    const buf = (await get()).rawPayload
    const wb = await load(buf)
    const ws = wb.getWorksheet('Productos')!
    const last = n + 1
    expect(ws.getCell(last, 1).value).toBeTruthy()
    expect(blank(ws.getCell(last + 1, 1).value)).toBe(true)
    for (const col of [4, 5, 7, 11, 13]) {
      expect(ws.getCell(last, col).dataValidation?.type, `validación col ${col} fila ${last}`).toBeTruthy()
    }
    const rows = await dataRows(buf)
    expect(rows).toHaveLength(n)
    const cats = rows.map((r) => r.categoria)
    expect(cats.slice(0, n / 2).every((c) => c === 'Bebidas')).toBe(true)
    expect(cats.slice(n / 2).every((c) => c === 'Lacteos')).toBe(true)
    const names = rows.slice(0, n / 2).map((r) => r.nombre)
    expect(names).toEqual([...names].sort())
    const parsed = await parseProductsFile(buf, { maxRows: 5000 })
    expect(parsed.rows).toHaveLength(n)
  })

  it('producto sin categoría (category_id NULL) sale al final con categoria vacía', async () => {
    await add({ code: 'C1', name: 'Zeta', brand: 'M', cat: 'zeta cat' })
    await add({ code: 'C2', name: 'Con', brand: 'M', cat: 'Lacteos' })
    await db.query(
      `INSERT INTO products (code,name,brand,name_key,brand_key,kind,price_unit,cost_price,stock,is_offer,category_id)
       VALUES ('N1','Aaa','M','aaa','m','unitario',10,5,1,false,NULL)`)
    const rows = await dataRows((await get()).rawPayload)
    expect(rows.map((r) => r.codigo)).toEqual(['C2', 'C1', 'N1'])
    expect(blank(rows[2]!.categoria)).toBe(true)
  })
})
