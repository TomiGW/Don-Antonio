/** Autenticación de rutas privadas: exige `Authorization: Bearer <accessToken>` válido del administrador. */
import type { FastifyRequest } from 'fastify'
import { unauthorized } from '../errors.js'

declare module 'fastify' {
  interface FastifyInstance { authenticate: (req: FastifyRequest) => Promise<void> }
  interface FastifyRequest { admin: string }
}

/** Crea el hook que verifica el token (firma, vencimiento, tipo `access` y usuario) y deja el usuario en `req.admin`. */
export function makeAuthenticate(verify: (token: string) => { sub?: string; typ?: string }, adminUsername: string) {
  return async (req: FastifyRequest) => {
    const m = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(req.headers.authorization ?? '')
    if (!m) throw unauthorized()
    let payload: { sub?: string; typ?: string }
    try { payload = verify(m[1]!) } catch { throw unauthorized() }
    if (payload.typ !== 'access' || payload.sub !== adminUsername) throw unauthorized()
    req.admin = payload.sub
  }
}
