/** Rutas HTTP de etiquetas (`/api/v1/labels...`): vista previa e impresión. */
import type { FastifyInstance } from 'fastify'
import type { Db } from '../../db/db.js'
import { NO_CONTROL_CHARS, requireAuth } from '../../http/schemas.js'
import { PRODUCT_CODE_PATTERN } from '../../domain/validation.js'
import type { Printer } from '../../printing/printer.js'
import * as service from './service.js'

/** Se identifica el producto por `codigo` o por `nombre`; `peso_g` solo aplica a pesables. */
const labelBody = {
  type: 'object', additionalProperties: false, minProperties: 1,
  properties: {
    codigo: { type: 'string', pattern: PRODUCT_CODE_PATTERN },
    nombre: { type: 'string', minLength: 1, maxLength: 200, pattern: NO_CONTROL_CHARS },
    peso_g: { type: 'integer', minimum: 1, maximum: 50000 },
  },
}

export async function labelRoutes(app: FastifyInstance, opts: { db: Db; printer: Printer }) {
  const { db, printer } = opts
  requireAuth(app)

  app.post('/labels/preview', { schema: { body: labelBody } },
    async (req) => service.previewLabel(db, req.body as service.LabelRequest))

  app.post('/labels', {
    schema: { body: labelBody },
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, // evita saturar la impresora
  }, async (req) => service.printLabel(db, printer, req.admin, req.body as service.LabelRequest, req.log))
}
