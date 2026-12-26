import { Writable } from 'node:stream'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import type { Db } from '../../src/db/db.js'
import { buildApp } from '../../src/app.js'
import { buildAuthedApp, ADMIN_PASSWORD, hashForTests } from '../helpers/auth.js'
import { buildTestApp } from '../helpers/app.js'
import { createTestDb } from '../helpers/db.js'
import { testConfig } from '../helpers/config.js'

const SQLI = [
  "' OR '1'='1", "'; DROP TABLE products;--", "\" OR \"\"=\"", "1; SELECT pg_sleep(5)--",
  "' UNION SELECT code,name,brand,name_key,brand_key,kind,price_unit,price_100g,price_250g,cost_price,stock,is_offer FROM products--",
  '%27%20OR%201=1', '\\', '%', '_', '\u0000', '$1', '${7*7}', '{{7*7}}',
]

describe('seguridad HTTP', () => {
  let app: FastifyInstance, db: Db, auth: Record<string, string>
  beforeAll(async () => { ({ app, db, auth } = await buildAuthedApp({ loginRateLimitMax: 1000 })) })
  afterAll(async () => { await app.close() })

  it('todas las rutas de /api/v1 (salvo login/refresh/logout) exigen autenticación, aun con body inválido', async () => {
    const id = '00000000-0000-0000-0000-000000000000'
    const routes: [string, string, unknown?][] = [
      ['POST', '/api/v1/products', {}], ['GET', '/api/v1/products/suggest'], ['GET', '/api/v1/products/suggest?q=a'],
      ['PATCH', '/api/v1/products/P-000001', {}], ['PATCH', '/api/v1/products/P-000001/stock', {}],
      ['DELETE', '/api/v1/products', {}], ['POST', '/api/v1/imports/products/dry-run'],
      ['POST', `/api/v1/imports/products/${id}/commit`], ['DELETE', `/api/v1/imports/products/${id}`],
      ['GET', '/api/v1/imports/products/template'], ['GET', '/api/v1/auth/me'],
      ['GET', '/api/v1/sales/V-000001/receipt'], ['POST', '/api/v1/sales/V-000001/receipt'], ['GET', '/api/v1/sales/x/receipt'],
    ]
    for (const [method, url, payload] of routes) {
      const res = await app.inject({ method: method as any, url, payload: payload as any })
      expect(res.statusCode, `${method} ${url}`).toBe(401)
    }
  })

  it('envía cabeceras de seguridad y no revela el framework', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' })
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['x-frame-options']).toBeDefined()
    expect(res.headers['strict-transport-security']).toBeDefined()
    expect(res.headers['x-powered-by']).toBeUndefined()
  })

  it('CORS solo habilita los orígenes configurados', async () => {
    const ok = await app.inject({ method: 'GET', url: '/health', headers: { origin: 'http://localhost:5173' } })
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173')
    const bad = await app.inject({ method: 'GET', url: '/health', headers: { origin: 'https://evil.example' } })
    expect(bad.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('un body JSON gigante se rechaza con 413', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/v1/products', headers: { ...auth, 'content-type': 'application/json' },
      payload: JSON.stringify({ nombre: 'x'.repeat(300_000) }) })
    expect(res.statusCode).toBe(413)
    expect(res.json().error.code).toBe('PAYLOAD_TOO_LARGE')
  })

  it('JSON mal formado ⇒ 400 sin detalles internos', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/v1/products', headers: { ...auth, 'content-type': 'application/json' }, payload: '{"a":' })
    expect(res.statusCode).toBe(400)
    expect(res.body).not.toMatch(/JSON|position|stack|at /)
  })

  it('rutas inexistentes devuelven el formato estándar', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/nada', headers: auth })
    expect(res.statusCode).toBe(404)
    expect(res.json().error.code).toBe('NOT_FOUND')
  })

  describe('inyección SQL', () => {
    it('suggest, PATCH, DELETE y login tratan los payloads como datos', async () => {
      for (const p of SQLI) {
        const s = await app.inject({ method: 'GET', url: `/api/v1/products/suggest?q=${encodeURIComponent(p)}`, headers: auth })
        expect(s.statusCode, `suggest ${p}`).toBeLessThan(500)
        const pa = await app.inject({ method: 'PATCH', url: `/api/v1/products/${encodeURIComponent(p)}`, headers: auth, payload: { nombre: 'x' } })
        expect(pa.statusCode, `patch ${p}`).toBeLessThan(500)
        const d = await app.inject({ method: 'DELETE', url: '/api/v1/products', headers: auth, payload: { codes: [p] } })
        expect(d.statusCode, `delete ${p}`).toBeLessThan(500)
        const l = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: p, password: p } })
        expect([400, 401], `login ${p}`).toContain(l.statusCode)
      }
      expect((await db.query('SELECT count(*)::int c FROM products')).rows[0].c).toBeGreaterThanOrEqual(0)
    })

    it('un nombre con payload SQL se guarda como texto y no altera la DB', async () => {
      const res = await app.inject({ method: 'POST', url: '/api/v1/products', headers: auth, payload: {
        nombre: "Robert'); DROP TABLE products;--", marca: "O'Reilly", categoria: 'Lacteos', tipo: 'unitario', precio: 1, precio_costo: 1, cantidad: 1 } })
      expect(res.statusCode).toBe(200)
      const r = await db.query(`SELECT name FROM products WHERE code=$1`, [res.json().codigo])
      expect(r.rows[0].name).toBe("Robert'); DROP TABLE products;--")
    })
  })

  describe('prototype pollution', () => {
    it('claves __proto__/constructor en el body no contaminan ni se aceptan', async () => {
      const res = await app.inject({ method: 'POST', url: '/api/v1/products', headers: { ...auth, 'content-type': 'application/json' },
        payload: '{"__proto__":{"polluted":true},"nombre":"a","marca":"b","categoria":"Lacteos","tipo":"unitario","precio":1,"precio_costo":1,"cantidad":1}' })
      expect(res.statusCode).toBeLessThan(500)
      expect(({} as any).polluted).toBeUndefined()
    })
  })
})

describe('errores y logs', () => {
  it('un fallo interno devuelve 500 genérico sin detalles', async () => {
    const real = await createTestDb()
    const broken: Db = { ...real, query: async () => { throw new Error('connection to 10.0.0.5 refused password=secreto') } }
    const app = await buildApp({ db: broken, config: testConfig() })
    const res = await app.inject({ method: 'GET', url: '/health' })
    expect(res.statusCode).toBe(500)
    expect(res.json()).toEqual({ error: { code: 'INTERNAL', message: 'Error interno del servidor.' } })
    expect(res.body).not.toMatch(/10\.0\.0\.5|secreto/)
    await app.close()
  })

  it('los logs no contienen tokens, claves ni cookies', async () => {
    let out = ''
    const stream = new Writable({ write(chunk, _e, cb) { out += chunk.toString(); cb() } })
    const db = await createTestDb()
    const app = await buildApp({ db, config: { ...testConfig(), nodeEnv: 'development', adminPasswordHash: await hashForTests(ADMIN_PASSWORD) }, logStream: stream })
    const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'admin', password: ADMIN_PASSWORD } })
    const token = login.json().accessToken as string
    const refresh = login.cookies.find((c) => c.name === 'refresh_token')!.value
    await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { authorization: `Bearer ${token}` } })
    await app.inject({ method: 'POST', url: '/api/v1/auth/refresh', cookies: { refresh_token: refresh } })
    await app.close()
    expect(out.length).toBeGreaterThan(0)
    for (const secret of [ADMIN_PASSWORD, token, refresh]) expect(out).not.toContain(secret)
  })

  it('en producción la cookie de refresh es Secure', async () => {
    const { app } = await buildTestApp({ nodeEnv: 'production', adminPasswordHash: await hashForTests(ADMIN_PASSWORD) })
    const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'admin', password: ADMIN_PASSWORD } })
    expect(res.cookies.find((c) => c.name === 'refresh_token')!.secure).toBe(true)
    await app.close()
  })
})

describe('rate limit global', () => {
  it('limita las solicitudes por IP con 429', async () => {
    const { app } = await buildTestApp({ globalRateLimitMax: 5 })
    const codes: number[] = []
    for (let i = 0; i < 8; i++) codes.push((await app.inject({ method: 'GET', url: '/health' })).statusCode)
    expect(codes).toEqual([200, 200, 200, 200, 200, 429, 429, 429])
    await app.close()
  })
})
