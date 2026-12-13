import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildTestApp } from '../helpers/app.js'

describe('GET /health', () => {
  let app: FastifyInstance
  beforeAll(async () => { app = (await buildTestApp()).app })
  afterAll(async () => { await app.close() })

  it('responde 200 y confirma conexión a la DB', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ status: 'ok', db: 'up' })
  })
})
