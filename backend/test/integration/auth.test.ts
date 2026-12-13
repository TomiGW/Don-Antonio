import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildTestApp } from '../helpers/app.js'
import { ADMIN_PASSWORD, hashForTests } from '../helpers/auth.js'

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')

describe('auth', () => {
  let app: FastifyInstance
  let secret: string
  beforeAll(async () => {
    const ctx = await buildTestApp({ adminPasswordHash: await hashForTests(ADMIN_PASSWORD), loginRateLimitMax: 1000 })
    app = ctx.app
    secret = ctx.config.jwtSecret
  })
  afterAll(async () => { await app.close() })

  const login = (payload: unknown) => app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: payload as any })
  const me = (token?: string) => app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: token ? { authorization: `Bearer ${token}` } : {} })

  describe('POST /auth/login', () => {
    it('con credenciales correctas devuelve access token y refresh en cookie httpOnly', async () => {
      const res = await login({ username: 'admin', password: ADMIN_PASSWORD })
      expect(res.statusCode).toBe(200)
      const body = res.json()
      expect(typeof body.accessToken).toBe('string')
      expect(body.expiresIn).toBeGreaterThan(0)
      expect(JSON.stringify(body)).not.toContain(ADMIN_PASSWORD)
      const cookie = res.cookies.find((c) => c.name === 'refresh_token')!
      expect(cookie.httpOnly).toBe(true)
      expect(cookie.sameSite).toBe('Strict')
      expect(cookie.path).toBe('/api/v1/auth')
    })

    it('clave o usuario incorrectos dan el mismo 401 genérico', async () => {
      const a = await login({ username: 'admin', password: 'mala' })
      const b = await login({ username: 'otro', password: ADMIN_PASSWORD })
      expect(a.statusCode).toBe(401)
      expect(b.statusCode).toBe(401)
      expect(a.json()).toEqual(b.json())
      expect(a.json().error.code).toBe('INVALID_CREDENTIALS')
    })

    it('rechaza body inválido o con campos extra (400)', async () => {
      expect((await login({ username: 'admin' })).statusCode).toBe(400)
      expect((await login({ username: 'admin', password: 'x', extra: 1 })).statusCode).toBe(400)
      expect((await login({ username: 'admin', password: 'x'.repeat(500) })).statusCode).toBe(400)
    })
  })

  describe('guard de rutas protegidas', () => {
    let token: string
    beforeAll(async () => { token = (await login({ username: 'admin', password: ADMIN_PASSWORD })).json().accessToken })

    it('sin token ⇒ 401', async () => { expect((await me()).statusCode).toBe(401) })
    it('con token válido ⇒ 200', async () => {
      const res = await me(token)
      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({ username: 'admin' })
    })
    it('token con firma alterada ⇒ 401', async () => {
      const [h, p, s] = token.split('.')
      const bad = `${h}.${p}.${s!.slice(0, -2)}${s!.endsWith('A') ? 'B' : 'A'}`
      expect((await me(bad)).statusCode).toBe(401)
    })
    it('token alg:none ⇒ 401', async () => {
      const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: 'admin', typ: 'access', exp: Math.floor(Date.now() / 1000) + 600 })}.`
      expect((await me(none)).statusCode).toBe(401)
    })
    it('token firmado con otro secreto ⇒ 401', async () => {
      const other = await buildTestApp({ jwtSecret: 'y'.repeat(48), adminPasswordHash: await hashForTests(ADMIN_PASSWORD) })
      const t = (await other.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'admin', password: ADMIN_PASSWORD } })).json().accessToken
      await other.app.close()
      expect((await me(t)).statusCode).toBe(401)
    })
    it('token vencido ⇒ 401', async () => {
      const expired = app.jwt.sign({ sub: 'admin', typ: 'access', exp: Math.floor(Date.now() / 1000) - 60 })
      expect((await me(expired)).statusCode).toBe(401)
    })
    it('un refresh token no sirve como access token ⇒ 401', async () => {
      const refreshTok = app.jwt.sign({ sub: 'admin', typ: 'refresh' }, { expiresIn: '1h' })
      expect((await me(refreshTok)).statusCode).toBe(401)
    })
    it('esquema distinto de Bearer ⇒ 401', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { authorization: `Basic ${token}` } })
      expect(res.statusCode).toBe(401)
    })
  })

  describe('refresh y logout', () => {
    const refreshCookie = async () => {
      const res = await login({ username: 'admin', password: ADMIN_PASSWORD })
      return res.cookies.find((c) => c.name === 'refresh_token')!.value
    }
    it('POST /auth/refresh con cookie válida entrega nuevo access token y rota la cookie', async () => {
      const value = await refreshCookie()
      const res = await app.inject({ method: 'POST', url: '/api/v1/auth/refresh', cookies: { refresh_token: value } })
      expect(res.statusCode).toBe(200)
      expect((await me(res.json().accessToken)).statusCode).toBe(200)
      expect(res.cookies.find((c) => c.name === 'refresh_token')).toBeTruthy()
    })
    it('sin cookie o con un access token como refresh ⇒ 401', async () => {
      expect((await app.inject({ method: 'POST', url: '/api/v1/auth/refresh' })).statusCode).toBe(401)
      const access = app.jwt.sign({ sub: 'admin', typ: 'access' }, { expiresIn: '5m' })
      expect((await app.inject({ method: 'POST', url: '/api/v1/auth/refresh', cookies: { refresh_token: access } })).statusCode).toBe(401)
    })
    it('POST /auth/logout borra la cookie', async () => {
      const res = await app.inject({ method: 'POST', url: '/api/v1/auth/logout' })
      expect(res.statusCode).toBe(204)
      const c = res.cookies.find((x) => x.name === 'refresh_token')!
      expect(c.value).toBe('')
    })
  })
})

describe('rate limit de login', () => {
  it('bloquea con 429 tras superar el máximo de intentos', async () => {
    const { app } = await buildTestApp({ adminPasswordHash: await hashForTests(ADMIN_PASSWORD), loginRateLimitMax: 3 })
    const codes: number[] = []
    for (let i = 0; i < 5; i++) {
      codes.push((await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'admin', password: 'mala' } })).statusCode)
    }
    expect(codes).toEqual([401, 401, 401, 429, 429])
    await app.close()
  })
})
