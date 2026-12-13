import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { FastifyInstance } from 'fastify'
import fastifyStatic from '@fastify/static'

/** Sirve el build del frontend (SPA) desde la misma API: un solo proceso y un solo origen. */
export async function registerFrontend(app: FastifyInstance, dist: string): Promise<void> {
  const root = resolve(dist)
  if (!existsSync(resolve(root, 'index.html'))) throw new Error(`FRONTEND_DIST no contiene un build válido: ${root}`)
  await app.register(fastifyStatic, { root, wildcard: false })
  // Rutas del router del front (/productos, /ventas…): el handler de 404 (errors.ts) devuelve index.html.
  ;(app as { spaFallback?: boolean }).spaFallback = true
}
