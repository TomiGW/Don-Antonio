import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import type { Db } from '../../src/db/db.js'
import type { FakePrinter } from '../helpers/app.js'
import { buildAuthedApp } from '../helpers/auth.js'
import { resetDb } from '../helpers/reset.js'

// Auditoría final: payloads reales de fórmulas/SQL/LIKE/TSPL/SVG contra export de productos, categorías, etiquetas y búsqueda.
const PAYLOADS = [
  `=cmd|' /C calc'!A0`, `=HYPERLINK("http://evil","x")`, '+SUM(1+1)', '-2+3', '@SUM(A1)', `=DDE("cmd";"/c calc";"x")`,
  `"; PRINT 1; TEXT 0,0,"3",0,1,1,"pwn`, `</text><script>alert(1)</script>`, `x'); DROP TABLE products;--`, '100% _ \\ natural',
]

describe('auditoría: inyección en exports, etiquetas y búsqueda', () => {
  let app: FastifyInstance, db: Db, auth: Record<string, string>, printer: FakePrinter
  beforeAll(async () => { ({ app, db, auth, printer } = await buildAuthedApp({ loginRateLimitMax: 1000 }) as never) })
  afterAll(async () => { await app.close() })
  beforeEach(async () => { await resetDb(db); printer.jobs.length = 0 })

  const sheetsXml = async (buf: Buffer) => {
    const zip = await JSZip.loadAsync(buf)
    return Promise.all(Object.keys(zip.files).filter((n) => /xl\/worksheets\/sheet\d+\.xml$/.test(n)).map((n) => zip.file(n)!.async('string')))
  }
  const create = (nombre: string, extra: object = {}) => app.inject({ method: 'POST', url: '/api/v1/products', headers: auth, payload: {
    nombre, marca: nombre.slice(0, 70), descripcion: nombre.slice(0, 400), categoria: 'Lacteos', tipo: 'unitario', precio: 10, precio_costo: 5, cantidad: 1, distribuidor: nombre.slice(0, 70), ...extra } as never })

  it('export de productos (alta manual con cada payload): sin fórmulas y textos idénticos', async () => {
    for (const [i, p] of PAYLOADS.entries()) {
      const res = await create(p, { marca: `M${i}${p}`.slice(0, 70) })
      expect(res.statusCode, `alta ${p}`).toBe(200)
    }
    const res = await app.inject({ method: 'GET', url: '/api/v1/imports/products/export', headers: auth })
    expect(res.statusCode).toBe(200)
    for (const xml of await sheetsXml(res.rawPayload)) expect(xml).not.toMatch(/<f[ >]/)
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(res.rawPayload as any)
    const names: string[] = []
    wb.getWorksheet('Productos')!.eachRow((row, n) => {
      if (n === 1) return
      for (const c of [2, 3, 6, 12]) expect(row.getCell(c).type).not.toBe(ExcelJS.ValueType.Formula)
      names.push(String(row.getCell(2).value))
    })
    expect(names.sort()).toEqual(PAYLOADS.map((p) => p.trim()).sort())
  })

  it('categoría con nombre tipo fórmula: se exporta como texto en la hoja y en la lista de la plantilla', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/v1/categories', headers: auth, payload: { nombre: '=1+1' } })
    if (created.statusCode !== 201) return // si la validación la rechaza, también es una defensa válida
    await create('Prod en cat rara', { categoria: '=1+1' })
    for (const url of ['/api/v1/imports/products/export', '/api/v1/imports/products/template']) {
      const res = await app.inject({ method: 'GET', url, headers: auth })
      for (const xml of await sheetsXml(res.rawPayload)) expect(xml).not.toMatch(/<f[ >]/)
    }
  })

  it('etiquetas: ni el TSPL ni el SVG permiten inyectar comandos ni HTML', async () => {
    const code = (await create(`"; PRINT 1; TEXT 0,0,"3",0,1,1,"pwn </text><script>alert(1)</script>`)).json().codigo as string
    const prev = await app.inject({ method: 'POST', url: '/api/v1/labels/preview', headers: auth, payload: { codigo: code } })
    expect(prev.statusCode).toBe(200)
    expect(prev.json().svg).not.toContain('<script')
    const pr = await app.inject({ method: 'POST', url: '/api/v1/labels', headers: auth, payload: { codigo: code } })
    expect(pr.statusCode).toBe(200)
    const tspl = printer.jobs[0]!.toString('latin1')
    // Cada comando TEXT tiene exactamente 2 comillas por argumento de texto (fuente y texto): no hay comillas extra del usuario.
    for (const line of tspl.split(/\r?\n/).filter((l) => l.startsWith('TEXT '))) expect(line.match(/"/g)!.length).toBe(4)
    expect(tspl.split(/\r?\n/).filter((l) => /^PRINT /.test(l))).toHaveLength(1)
  })

  it('búsqueda: comodines LIKE (% _ \\) se tratan como texto literal', async () => {
    await create('Aceite 100% puro'); await create('Aceite comun')
    const q = async (t: string) => (await app.inject({ method: 'GET', url: `/api/v1/products/suggest?q=${encodeURIComponent(t)}`, headers: auth })).json().items.map((i: any) => i.nombre)
    expect(await q('100%')).toEqual(['Aceite 100% puro'])
    expect(await q('%')).toEqual(['Aceite 100% puro'])
    expect(await q('_')).toEqual([])
    expect(await q('\\')).toEqual([])
  })
})
