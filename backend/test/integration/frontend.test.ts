import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildTestApp } from '../helpers/app.js'

describe('frontend servido por la API (FRONTEND_DIST)', () => {
  let app: FastifyInstance
  let dir: string
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'dist-'))
    writeFileSync(join(dir, 'index.html'), '<html>app</html>')
    mkdirSync(join(dir, 'assets'))
    writeFileSync(join(dir, 'assets', 'a.js'), 'console.log(1)')
    app = (await buildTestApp({ frontendDist: dir })).app
  })
  afterAll(async () => { await app.close(); rmSync(dir, { recursive: true, force: true }) })

  it('sirve index.html en / y en rutas del router del front', async () => {
    for (const url of ['/', '/productos']) {
      const res = await app.inject({ method: 'GET', url })
      expect(res.statusCode).toBe(200)
      expect(res.body).toContain('app')
    }
  })
  it('sirve los assets estáticos', async () => {
    expect((await app.inject({ method: 'GET', url: '/assets/a.js' })).statusCode).toBe(200)
  })
  it('la API desconocida sigue respondiendo 404 JSON y /health funciona', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/nada' })
    expect(res.statusCode).toBe(404)
    expect(res.json().error.code).toBe('NOT_FOUND')
    expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200)
  })
})
