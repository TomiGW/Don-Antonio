import type { FastifyInstance } from 'fastify'
import type { Db } from '../../db/db.js'
import type { Printer } from '../../printing/printer.js'
import * as svc from './service.js'

const body = {
  type: 'object', additionalProperties: false, minProperties: 1,
  properties: {
    codigo: { type: 'string', pattern: '^[A-Za-z0-9._-]{1,32}$' },
    nombre: { type: 'string', minLength: 1, maxLength: 200, pattern: '^[^\\u0000-\\u001f\\u007f]+$' },
    peso_g: { type: 'integer', minimum: 1, maximum: 50000 },
  },
}

export async function labelRoutes(app: FastifyInstance, opts: { db: Db; printer: Printer }) {
  const { db, printer } = opts
  app.addHook('onRequest', async (req) => app.authenticate(req))

  app.post('/labels/preview', { schema: { body } },
    async (req) => svc.previewLabel(db, req.body as svc.LabelRequest))

  app.post('/labels', {
    schema: { body },
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, // evita saturar la impresora
  }, async (req) => svc.printLabel(db, printer, req.admin, req.body as svc.LabelRequest, req.log))
}
