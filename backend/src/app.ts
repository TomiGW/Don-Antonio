import Fastify, { type FastifyInstance } from 'fastify'
import helmet from '@fastify/helmet'
import cors from '@fastify/cors'
import cookie from '@fastify/cookie'
import jwt from '@fastify/jwt'
import rateLimit from '@fastify/rate-limit'
import type { Config } from './config.js'
import type { Db } from './db/db.js'
import { AppError, registerErrorHandler } from './errors.js'
import { makeAuthenticate } from './auth/guard.js'
import { authRoutes } from './modules/auth/routes.js'
import { productRoutes } from './modules/products/routes.js'
import { importRoutes } from './modules/imports/routes.js'
import { labelRoutes } from './modules/labels/routes.js'
import { registerFrontend } from './frontend.js'
import { createPrinter, type Printer } from './printing/printer.js'

export interface AppDeps { db: Db; config: Config; logStream?: NodeJS.WritableStream; printer?: Printer }

export async function buildApp({ db, config, logStream, printer }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.nodeEnv === 'test' && !logStream ? false : {
      level: 'info',
      ...(logStream ? { stream: logStream } : {}),
      redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]', '*.password'],
    },
    bodyLimit: 256 * 1024, // JSON; los archivos van por multipart con su propio límite
    // Validación estricta: no se descartan campos extra ni se convierten tipos silenciosamente.
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false, useDefaults: false, allErrors: true } },
  })

  registerErrorHandler(app)
  await app.register(helmet)
  await app.register(cors, { origin: config.corsOrigins, credentials: true })
  await app.register(cookie)
  await app.register(jwt, {
    secret: config.jwtSecret,
    sign: { algorithm: 'HS256' },
    verify: { algorithms: ['HS256'] },
  })
  await app.register(rateLimit, {
    global: true,
    max: config.globalRateLimitMax,
    timeWindow: '1 minute',
    errorResponseBuilder: () => new AppError(429, 'RATE_LIMITED', 'Demasiados intentos. Probá de nuevo en un minuto.'),
  })
  app.decorate('authenticate', makeAuthenticate((t) => app.jwt.verify(t), config.adminUsername))

  app.get('/health', async () => {
    await db.query('SELECT 1')
    return { status: 'ok', db: 'up' }
  })

  await app.register(async (api) => {
    await api.register(authRoutes, { prefix: '/auth', config })
    await api.register(async (priv) => { await priv.register(productRoutes, { db })
      await priv.register(importRoutes, { db, config })
      await priv.register(labelRoutes, { db, printer: printer ?? createPrinter(config) })
    })
  }, { prefix: '/api/v1' })

  if (config.frontendDist) await registerFrontend(app, config.frontendDist)

  app.addHook('onClose', async () => { await db.close() })
  return app
}
