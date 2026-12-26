import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import type { Db } from '../../src/db/db.js'
import { buildAuthedApp } from '../helpers/auth.js'
import { resetDb } from '../helpers/reset.js'
import { buildXlsx, pesoRow, sheet, unitRow, type Cell } from '../helpers/xlsx.js'
import { uploadDryRun } from '../helpers/upload.js'

/** Advertencia no bloqueante: fiambre pesable con `precio_250g` mayor que `precio_100g` (ambos por 100 g). */
describe('importación: advertencia de precio por 250 g mayor que el común', () => {
  let app: FastifyInstance, db: Db, auth: Record<string, string>
  beforeAll(async () => { ({ app, db, auth } = await buildAuthedApp({ loginRateLimitMax: 1000, importMaxRows: 1000 })) })
  afterAll(async () => { await app.close() })
  beforeEach(async () => { await resetDb(db) })

  const dry = async (...rows: Cell[][]) =>
    (await uploadDryRun(app, auth, 'carga.xlsx', await buildXlsx(sheet(...rows)))).json()
  const commit = (id: string) => app.inject({ method: 'POST', url: `/api/v1/imports/products/${id}/commit`, headers: auth })
  const seed = (code: string, name: string, deleted = false) =>
    db.query(`INSERT INTO products (code,name,brand,name_key,brand_key,kind,price_unit,cost_price,stock,is_offer,deleted_at)
              VALUES ($1,$2,'Marca',lower($2),'marca','unitario',100,50,3,false,$3)`, [code, name, deleted ? new Date() : null])
  const prices = (p100: Cell, p250: Cell) => ({ precio_100g: p100, precio_250g: p250 })
  /** Advertencias de precio: todo aviso que no sea de código existente / reactivado / coincidencia por nombre. */
  const priceWarnings = (b: any) =>
    b.warnings.filter((w: any) => !['EXISTING_CODE', 'REACTIVATED_CODE', 'MATCHED_BY_NAME'].includes(w.code))

  it('mayor: una advertencia en warnings (no en errors) y se puede continuar', async () => {
    const b = await dry(pesoRow('F1', prices(800, 900)))
    expect(b.errors).toEqual([])
    expect(b.totalErrors).toBe(0)
    expect(b.summary.errorRows).toBe(0)
    expect(b.canContinue).toBe(true)
    expect(b.batchId).toEqual(expect.any(String))
    expect(b.totalWarnings).toBe(1)
    expect(b.warnings).toEqual([expect.objectContaining({ row: 2, codigo: 'F1', message: expect.stringMatching(/250/) })])
    expect(b.warnings[0].code).toBe('TIER_PRICE_HIGHER')
  })

  it('la importación con advertencia se confirma y guarda los precios tal como se cargaron', async () => {
    const b = await dry(pesoRow('F1', prices(800, 900)))
    expect((await commit(b.batchId)).statusCode).toBe(200)
    const p = (await db.query(`SELECT * FROM products WHERE code='F1'`)).rows[0] as any
    expect([Number(p.price_100g), Number(p.price_250g)]).toEqual([800, 900])
  })

  it.each([
    ['igual', 800, 800],
    ['igual escrito distinto', '800', '800,00'],
    ['menor', 800, 760],
    ['mayor como texto pero menor como número', '1000', '900'],
  ] as [string, Cell, Cell][])('%s: sin advertencia', async (_n, p100, p250) => {
    const b = await dry(pesoRow('F1', prices(p100, p250)))
    expect(b.errors).toEqual([])
    expect(b.warnings).toEqual([])
    expect(b.canContinue).toBe(true)
  })

  it.each([
    ['numérico, no alfabético', '900', '1000'],
    ['coma decimal', '800,50', '800,51'],
    ['coma contra número', 800, '800,01'],
    ['centavos', 800, 800.01],
    ['espacios alrededor', ' 900 ', ' 1000 '],
  ] as [string, Cell, Cell][])('%s: advierte', async (_n, p100, p250) => {
    const b = await dry(pesoRow('F1', prices(p100, p250)))
    expect(b.errors).toEqual([])
    expect(priceWarnings(b)).toHaveLength(1)
  })

  it.each([
    ['250 vacío', 800, null],
    ['100 vacío', null, 900],
    ['250 no numérico', 800, 'abc'],
    ['250 con separador de miles', 800, '1.000,00'],
    ['100 no numérico', 'abc', 900],
    ['250 con 3 decimales', 800, '900,123'],
    ['100 negativo', -1, 900],
  ] as [string, Cell, Cell][])('%s: error de la fila y sin advertencia de precio', async (_n, p100, p250) => {
    const b = await dry(pesoRow('F1', prices(p100, p250)))
    expect(b.canContinue).toBe(false)
    expect(b.errors.length).toBeGreaterThan(0)
    expect(b.warnings).toEqual([])
  })

  it.each([
    ['unitario de Fiambres', unitRow('U1', { categoria: 'Fiambres', ...prices(800, 900) })],
    ['unitario de otra categoría', unitRow('U1', prices(800, 900))],
    ['pesable sin tramos', pesoRow('P1', { categoria: 'Lacteos', precio: 4500, ...prices(800, 900) })],
  ])('%s: los precios por tramos se ignoran y no advierte', async (_n, row) => {
    const b = await dry(row)
    expect(b.errors).toEqual([])
    expect(b.warnings).toEqual([])
    expect(b.canContinue).toBe(true)
  })

  it('una advertencia por cada fila afectada, ordenadas por fila, sin código incluido', async () => {
    const b = await dry(
      pesoRow('F1', prices(800, 900)), pesoRow('F2', prices(800, 700)),
      pesoRow('', { codigo: null, nombre: 'Sin codigo', ...prices(10, 20) }),
    )
    expect(b.totalWarnings).toBe(2)
    expect(b.warnings.map((w: any) => w.row)).toEqual([2, 4])
    expect(b.canContinue).toBe(true)
  })

  it('convive con las advertencias de código existente, reactivado y coincidencia por nombre', async () => {
    await seed('E1', 'Existente')
    await seed('R1', 'Borrado', true)
    await seed('N1', 'Por nombre')
    const b = await dry(
      pesoRow('F0', prices(800, 700)),
      pesoRow('E1', prices(800, 900)),
      pesoRow('R1', prices(800, 900)),
      pesoRow('', { codigo: null, nombre: 'Por nombre', ...prices(800, 900) }),
    )
    expect(b.errors).toEqual([])
    expect(b.canContinue).toBe(true)
    expect(b.totalWarnings).toBe(6)
    expect(b.warnings.map((w: any) => w.row).sort()).toEqual([3, 3, 4, 4, 5, 5])
    expect(priceWarnings(b).map((w: any) => [w.row, w.codigo])).toEqual([[3, 'E1'], [4, 'R1'], [5, 'N1']])
    // Las de precio van primero.
    expect(b.warnings.slice(0, 3).map((w: any) => w.code)).toEqual(Array(3).fill('TIER_PRICE_HIGHER'))
    expect((await commit(b.batchId)).statusCode).toBe(200)
  })

  it('archivo con errores en otra fila: la advertencia se informa igual y no suma a errorRows', async () => {
    const b = await dry(pesoRow('F1', prices(800, 900)), unitRow('U1', { precio: -1 }))
    expect(b.canContinue).toBe(false)
    expect(b.summary.errorRows).toBe(1)
    expect(priceWarnings(b).map((w: any) => w.row)).toEqual([2])
  })

  it('totalWarnings cuenta todas aunque la lista se recorte a 200', async () => {
    const rows = Array.from({ length: 205 }, (_, i) => pesoRow(`F${i}`, { nombre: `Item ${i}`, ...prices(800, 900) }))
    const b = await dry(...rows)
    expect(b.totalWarnings).toBe(205)
    expect(b.warnings).toHaveLength(200)
    expect(b.warningsTruncated).toBe(true)
    expect(b.canContinue).toBe(true)
  })

  it('con más de 200 productos existentes, la advertencia de precio de la última fila entra en la lista', async () => {
    const n = 205
    for (let i = 0; i < n; i++) await seed(`E${i}`, `Existente ${i}`)
    const rows = Array.from({ length: n }, (_, i) => unitRow(`E${i}`, { nombre: `Existente ${i}` }))
    const b = await dry(...rows, pesoRow('F1', prices(800, 900)))
    expect(b.errors).toEqual([])
    expect(b.canContinue).toBe(true)
    expect(b.totalWarnings).toBe(n + 1)
    expect(b.warnings).toHaveLength(200)
    expect(b.warningsTruncated).toBe(true)
    expect(b.warnings).toContainEqual(expect.objectContaining({ row: n + 2, codigo: 'F1', code: 'TIER_PRICE_HIGHER' }))
  })
})
