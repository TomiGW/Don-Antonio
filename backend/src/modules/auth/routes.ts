import argon2 from 'argon2'
import type { FastifyInstance, FastifyReply } from 'fastify'
import type { Config } from '../../config.js'
import { AppError, unauthorized } from '../../errors.js'

/** "15m" → 900. Acepta s, m, h, d. */
export function ttlSeconds(ttl: string): number {
  const m = /^(\d+)([smhd])$/.exec(ttl)
  if (!m) throw new Error(`TTL inválido: ${ttl}`)
  return Number(m[1]) * { s: 1, m: 60, h: 3600, d: 86400 }[m[2] as 's' | 'm' | 'h' | 'd']
}

const COOKIE = 'refresh_token'
const COOKIE_PATH = '/api/v1/auth'

/**
 * Rutas de sesión (`/api/v1/auth`): `login` entrega un access token (JSON, corto) y un refresh token (cookie httpOnly);
 * `refresh` renueva ambos; `logout` borra la cookie; `me` devuelve el usuario.
 */
export async function authRoutes(app: FastifyInstance, opts: { config: Config }) {
  const { config } = opts
  const accessSeconds = ttlSeconds(config.accessTokenTtl)

  const issue = (reply: FastifyReply, username: string) => {
    const accessToken = app.jwt.sign({ sub: username, typ: 'access' }, { expiresIn: accessSeconds })
    const refresh = app.jwt.sign({ sub: username, typ: 'refresh' }, { expiresIn: config.refreshTokenTtlSeconds })
    reply.setCookie(COOKIE, refresh, {
      httpOnly: true, sameSite: 'strict', secure: config.cookieSecure ?? config.nodeEnv === 'production',
      path: COOKIE_PATH, maxAge: config.refreshTokenTtlSeconds,
    })
    return { accessToken, expiresIn: accessSeconds }
  }

  app.post('/login', {
    config: { rateLimit: { max: config.loginRateLimitMax, timeWindow: '1 minute' } },
    schema: {
      body: {
        type: 'object', required: ['username', 'password'], additionalProperties: false,
        properties: { username: { type: 'string', minLength: 1, maxLength: 100 }, password: { type: 'string', minLength: 1, maxLength: 200 } },
      },
    },
  }, async (req, reply) => {
    const { username, password } = req.body as { username: string; password: string }
    // Se verifica siempre la clave (aun con usuario inexistente) para no filtrar por tiempo de respuesta.
    let passwordOk = false
    try { passwordOk = await argon2.verify(config.adminPasswordHash, password) } catch { passwordOk = false }
    const userOk = username === config.adminUsername
    if (!(userOk && passwordOk)) throw new AppError(401, 'INVALID_CREDENTIALS', 'Usuario o contraseña incorrectos.')
    return issue(reply, username)
  })

  app.post('/refresh', async (req, reply) => {
    const token = req.cookies[COOKIE]
    if (!token) throw unauthorized()
    let payload: { sub?: string; typ?: string }
    try { payload = app.jwt.verify(token) } catch { throw unauthorized() }
    if (payload.typ !== 'refresh' || payload.sub !== config.adminUsername) throw unauthorized()
    return issue(reply, payload.sub)
  })

  app.post('/logout', async (_req, reply) => {
    reply.clearCookie(COOKIE, { path: COOKIE_PATH })
    return reply.status(204).send()
  })

  app.get('/me', { preHandler: app.authenticate }, async (req) => ({ username: req.admin }))
}
