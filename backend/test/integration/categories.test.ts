import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import type { Db } from '../../src/db/db.js'
import { buildAuthedApp } from '../helpers/auth.js'
import { resetDb } from '../helpers/reset.js'

describe('categorías', () => {
  let app: FastifyInstance, db: Db, auth: Record<string, string>
  beforeAll(async () => { ({ app, db, auth } = await buildAuthedApp({ loginRateLimitMax: 1000 })) })
  afterAll(async () => { await app.close() })
  beforeEach(async () => { await resetDb(db) })

  const list = (headers = auth) => app.inject({ method: 'GET', url: '/api/v1/categories', headers })
  const create = (payload: unknown, headers = auth) => app.inject({ method: 'POST', url: '/api/v1/categories', payload: payload as any, headers })
  const names = async () => (await list()).json().items.map((c: any) => c.nombre)

  it('exige autenticación', async () => {
    expect((await list({})).statusCode).toBe(401)
    expect((await create({ nombre: 'X' }, {})).statusCode).toBe(401)
  })

  it('trae las 6 categorías iniciales; solo Fiambres cobra sus pesables por tramos de 100/250 g', async () => {
    const { items } = (await list()).json()
    expect(items.map((c: any) => [c.nombre, c.tramos])).toEqual([
      ['Fiambres', true], ['Lacteos', false], ['Pastas', false], ['Conservar', false], ['Bebidas', false], ['Veganos', false],
    ])
  })

  it('crea una categoría nueva por unidad, la lista al final y deja registro de auditoría', async () => {
    const res = await create({ nombre: '  Limpieza ' })
    expect(res.statusCode).toBe(201)
    expect(res.json()).toMatchObject({ nombre: 'Limpieza', tramos: false })
    expect(await names()).toEqual(['Fiambres', 'Lacteos', 'Pastas', 'Conservar', 'Bebidas', 'Veganos', 'Limpieza'])
    expect((await db.query(`SELECT detail FROM audit_log WHERE action='category.create'`)).rows[0].detail).toEqual({ categoria: 'Limpieza' })
  })

  it('una categoría nueva no cobra por tramos: el campo no se acepta', async () => {
    expect((await create({ nombre: 'Granel', tramos: true })).statusCode).toBe(400)
  })

  it('el nombre no puede repetirse (sin importar tildes ni mayúsculas) ⇒ 409', async () => {
    for (const nombre of ['Lacteos', 'LÁCTEOS', ' fiambres ']) {
      const res = await create({ nombre })
      expect(res.statusCode).toBe(409)
      expect(res.json().error.code).toBe('DUPLICATE_CATEGORY')
    }
    expect(await names()).toHaveLength(6)
  })

  it('valida el nombre: obligatorio, sin caracteres de control y hasta 40 caracteres', async () => {
    expect((await create({})).json().error.message).toBe("Falta cargar el siguiente dato: 'nombre'.")
    expect((await create({ nombre: '   ' })).json().error.message).toBe("Falta cargar el siguiente dato: 'nombre'.")
    for (const nombre of ['a\u0000b', 'x'.repeat(41), 123, true]) {
      const res = await create({ nombre })
      expect(res.statusCode, String(nombre)).toBe(400)
    }
    expect((await create({ nombre: 'x', otro: 1 })).statusCode).toBe(400)
    expect(await names()).toHaveLength(6)
  })

  it('una categoría nueva admite productos unitarios y pesables (estos últimos con precio por kilo)', async () => {
    await create({ nombre: 'Panificados' })
    const load = (p: Record<string, unknown>) => app.inject({ method: 'POST', url: '/api/v1/products', headers: auth,
      payload: { marca: 'Sol', categoria: 'panificados', precio_costo: 500, cantidad: 4, ...p } as any })
    expect((await load({ nombre: 'Pan de campo', tipo: 'pesable', precio: 4500 })).statusCode).toBe(200)
    expect((await load({ nombre: 'Prepizza', tipo: 'unitario', precio: 1200 })).statusCode).toBe(200)
    const items = (await app.inject({ method: 'GET', url: '/api/v1/products', headers: auth })).json().items
    expect(items.map((i: any) => [i.nombre, i.categoria, i.tipo, i.precio, i.precio_100g])).toEqual([
      ['Pan de campo', 'Panificados', 'pesable', 4500, null], ['Prepizza', 'Panificados', 'unitario', 1200, null]])
  })

  it('un producto se puede cargar en una categoría nueva y se vende por unidad', async () => {
    await create({ nombre: 'Limpieza' })
    const res = await app.inject({ method: 'POST', url: '/api/v1/products', headers: auth,
      payload: { nombre: 'Lavandina', marca: 'Ayudín', categoria: 'limpieza', tipo: 'unitario', descripcion: '1 L', precio: 800, precio_costo: 500, cantidad: 4 } })
    expect(res.statusCode).toBe(200)
    const items = (await app.inject({ method: 'GET', url: '/api/v1/products', headers: auth })).json().items
    expect(items[0]).toMatchObject({ nombre: 'Lavandina', categoria: 'Limpieza', descripcion: '1 L', tipo: 'unitario', precio: 800 })
  })
})
