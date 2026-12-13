/** Rutas HTTP de categorías (`/api/v1/categories`). Solo validan la entrada y delegan en `service.ts`. */
import type { FastifyInstance } from 'fastify'
import type { Db } from '../../db/db.js'
import { requireAuth } from '../../http/schemas.js'
import * as service from './service.js'

export async function categoryRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts
  requireAuth(app)

  app.get('/categories', async () => service.listCategories(db))

  // El contenido del nombre lo valida el service (mensajes del documento de requisitos).
  app.post('/categories', {
    schema: { body: { type: 'object', required: ['nombre'], additionalProperties: false,
      properties: { nombre: { type: ['string', 'number', 'boolean', 'null'], maxLength: 200 } } } },
  }, async (req, reply) => reply.status(201).send(await service.createCategory(db, req.admin, (req.body as { nombre: unknown }).nombre)))
}
