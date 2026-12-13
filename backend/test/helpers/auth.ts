import argon2 from 'argon2'
import type { FastifyInstance } from 'fastify'
import { buildTestApp } from './app.js'

export const ADMIN_PASSWORD = 'Clave-de-prueba-123!'
// Parámetros baratos solo para tests; el hash de producción usa los defaults de argon2id.
export const hashForTests = (p: string) => argon2.hash(p, { type: argon2.argon2id, memoryCost: 1024, timeCost: 2, parallelism: 1 })

export async function buildAuthedApp(overrides: Parameters<typeof buildTestApp>[0] = {}) {
  const adminPasswordHash = await hashForTests(ADMIN_PASSWORD)
  const ctx = await buildTestApp({ adminPasswordHash, ...overrides })
  const token = await login(ctx.app)
  return { ...ctx, token, auth: { authorization: `Bearer ${token}` } }
}

export async function login(app: FastifyInstance, password = ADMIN_PASSWORD, username = 'admin') {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username, password } })
  if (res.statusCode !== 200) throw new Error(`login falló: ${res.statusCode} ${res.body}`)
  return res.json().accessToken as string
}
