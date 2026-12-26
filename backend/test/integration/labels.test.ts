import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import type { Db } from '../../src/db/db.js'
import { buildAuthedApp } from '../helpers/auth.js'
import type { FakePrinter } from '../helpers/app.js'
import { resetDb } from '../helpers/reset.js'

describe('etiquetas', () => {
  let app: FastifyInstance, db: Db, auth: Record<string, string>, printer: FakePrinter
  beforeAll(async () => { ({ app, db, auth, printer } = await buildAuthedApp({ loginRateLimitMax: 1000 }) as never) })
  afterAll(async () => { await app.close() })

  let unitario: string, pesable: string
  beforeEach(async () => {
    await resetDb(db)
    printer.jobs.length = 0
    printer.fail = false
    const mk = async (p: object) => (await app.inject({ method: 'POST', url: '/api/v1/products', headers: auth, payload: p as never })).json().codigo as string
    unitario = await mk({ nombre: 'Queso cremoso', marca: 'X', categoria: 'Lacteos', tipo: 'unitario', precio: 1500, precio_costo: 900, cantidad: 5 })
    pesable = await mk({ nombre: 'Jamón cocido', marca: 'Y', categoria: 'Fiambres', tipo: 'pesable', precio_100g: 800, precio_250g: 760, precio_costo: 500, cantidad: 3 })
  })

  const post = (url: string, payload: unknown, headers = auth) => app.inject({ method: 'POST', url: `/api/v1/labels${url}`, payload: payload as never, headers })

  it('exige autenticación', async () => {
    expect((await post('', { codigo: unitario }, {})).statusCode).toBe(401)
    expect((await post('/preview', { codigo: unitario }, {})).statusCode).toBe(401)
  })

  it('imprime un unitario con su precio, ignorando el peso', async () => {
    const res = await post('', { codigo: unitario, peso_g: 300 })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ codigo: unitario, precio: 1500, precio_kg: null, impreso: true })
    expect(printer.jobs).toHaveLength(1)
    const t = printer.jobs[0]!.toString('latin1')
    expect(t).toContain('SIZE 54 mm,43 mm')
    expect(t).toContain('$ 1.500,00')
    expect(t).not.toContain('Peso:')
  })

  it('imprime un pesable calculando el valor según el tramo', async () => {
    const r100 = (await post('', { codigo: pesable, peso_g: 100 })).json()
    expect(r100).toMatchObject({ precio: 800, precio_kg: 8000, peso_g: 100 })
    const r350 = (await post('', { codigo: pesable, peso_g: 350 })).json()
    expect(r350).toMatchObject({ precio: 2660, precio_kg: 7600 })
    expect(printer.jobs).toHaveLength(2)
    expect(printer.jobs[1]!.toString('latin1')).toContain('Peso: 350 g')
  })

  it('cambia de precio justo en 250 g (los dos precios son por 100 g)', async () => {
    const r249 = (await post('', { codigo: pesable, peso_g: 249 })).json()
    expect(r249).toMatchObject({ precio: 1992, precio_kg: 8000 })
    const r250 = (await post('', { codigo: pesable, peso_g: 250 })).json()
    expect(r250).toMatchObject({ precio: 1900, precio_kg: 7600 })
    const [t249, t250] = printer.jobs.map((j) => j.toString('latin1'))
    expect(t249).toContain('$ 1.992,00')
    expect(t249).toContain('Precio x kg: $ 8.000,00')
    expect(t250).toContain('$ 1.900,00')
    expect(t250).toContain('Precio x kg: $ 7.600,00')
  })

  it('imprime un pesable que no es de Fiambres con su precio por kilo (proporcional al peso, sin tramos)', async () => {
    const pan = (await app.inject({ method: 'POST', url: '/api/v1/products', headers: auth,
      payload: { nombre: 'Pan de campo', marca: 'Sol', categoria: 'Veganos', tipo: 'pesable', precio: 4500, precio_costo: 2000, cantidad: 4 } as never })).json().codigo
    expect((await post('', { codigo: pan })).statusCode).toBe(400) // el peso es obligatorio
    const r = (await post('', { codigo: pan, peso_g: 350 })).json()
    expect(r).toMatchObject({ precio: 1575, precio_kg: 4500, peso_g: 350 })
  })

  it('busca por nombre (sin tildes ni mayúsculas) cuando no hay código', async () => {
    const res = await post('', { nombre: 'JAMON COCIDO', peso_g: 250 })
    expect(res.statusCode).toBe(200)
    expect(res.json().codigo).toBe(pesable)
  })

  it('pesable sin peso → 400; menos de 100 g o más de 50 kg → 400', async () => {
    const sin = await post('', { codigo: pesable })
    expect(sin.statusCode).toBe(400)
    expect(sin.json().error.message).toBe("Falta cargar el siguiente dato: 'peso_g'.")
    expect((await post('', { codigo: pesable, peso_g: 99 })).statusCode).toBe(400)
    expect((await post('', { codigo: pesable, peso_g: 50001 })).statusCode).toBe(400)
    expect((await post('', { codigo: pesable, peso_g: 50000 })).statusCode).toBe(200)
    expect((await post('', { codigo: pesable, peso_g: 1.5 })).statusCode).toBe(400)
    expect(printer.jobs).toHaveLength(1)
  })

  it('producto inexistente → 404; cuerpo vacío o campos extra → 400', async () => {
    expect((await post('', { codigo: 'NOPE' })).statusCode).toBe(404)
    expect((await post('', { nombre: 'no existe' })).statusCode).toBe(404)
    expect((await post('', {})).statusCode).toBe(400)
    expect((await post('', { codigo: unitario, extra: 1 })).statusCode).toBe(400)
  })

  it('no etiqueta productos eliminados', async () => {
    await app.inject({ method: 'DELETE', url: '/api/v1/products', headers: auth, payload: { codes: [unitario] } })
    expect((await post('', { codigo: unitario })).statusCode).toBe(404)
  })

  it('preview calcula sin imprimir', async () => {
    const res = await post('/preview', { codigo: pesable, peso_g: 500 })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ codigo: pesable, tipo: 'pesable', peso_g: 500, precio: 3800, precio_kg: 7600 })
    expect(printer.jobs).toHaveLength(0)
  })

  it('preview devuelve el SVG de la etiqueta (unitario y pesable) sin persistir nada', async () => {
    const u = (await post('/preview', { codigo: unitario })).json()
    expect(u.svg).toContain('<svg')
    expect(u.svg).toContain('Cod: ' + unitario)
    expect(u.svg).toContain('$ 1.500,00')
    const w = (await post('/preview', { codigo: pesable, peso_g: 350 })).json()
    expect(w.svg).toContain('Peso: 350 g')
    expect(w.svg).toContain('Precio x kg')
    // no se guarda nada: ni impresión ni auditoría ni tablas nuevas
    expect(printer.jobs).toHaveLength(0)
    expect((await db.query("SELECT 1 FROM audit_log WHERE action LIKE 'label.%'")).rows).toHaveLength(0)
  })

  it('preview de un pesable sin peso devuelve el producto sin precio ni SVG (todavía no se puede calcular)', async () => {
    const res = await post('/preview', { codigo: pesable })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ codigo: pesable, tipo: 'pesable', peso_g: null, precio: null, svg: null })
    expect((await post('/preview', { codigo: pesable, peso_g: 50 })).statusCode).toBe(400)
  })

  it('falla de impresora → 502 sin filtrar detalles y sin auditar', async () => {
    printer.fail = true
    const res = await post('', { codigo: unitario })
    expect(res.statusCode).toBe(502)
    expect(res.json().error.code).toBe('PRINTER_ERROR')
    expect(res.body).not.toContain('boom')
    expect((await db.query("SELECT 1 FROM audit_log WHERE action='label.print'")).rows).toHaveLength(0)
  })

  it('audita las impresiones', async () => {
    await post('', { codigo: pesable, peso_g: 100 })
    const r = await db.query<{ detail: { codigo: string; peso_g: number } }>("SELECT detail FROM audit_log WHERE action='label.print'")
    expect(r.rows).toHaveLength(1)
    expect(r.rows[0]!.detail).toMatchObject({ codigo: pesable, peso_g: 100 })
  })
})
