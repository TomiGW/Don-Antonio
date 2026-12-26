/** Rutas HTTP de la carga masiva por Excel (`/api/v1/imports/products...`). Flujo: dry-run → commit (o cancelar). */
import multipart from '@fastify/multipart'
import type { FastifyInstance } from 'fastify'
import type { Config } from '../../config.js'
import type { Db } from '../../db/db.js'
import { AppError, missingField } from '../../errors.js'
import { buildProductsExport, buildTemplate } from '../../excel/template.js'
import { requireAuth } from '../../http/schemas.js'
import { listCategories } from '../categories/repo.js'
import { listActiveForExport } from '../products/repo.js'
import * as service from './service.js'

const batchIdParam = { type: 'object', required: ['batchId'], properties: { batchId: { type: 'string', format: 'uuid' } } }
const unsupportedFile = () => new AppError(415, 'UNSUPPORTED_FILE', service.UNSUPPORTED_FILE_MSG)
const batchIdOf = (req: { params: unknown }) => (req.params as { batchId: string }).batchId

export async function importRoutes(app: FastifyInstance, opts: { db: Db; config: Config }) {
  const { db, config } = opts
  requireAuth(app)
  await app.register(multipart, {
    limits: { fileSize: config.importMaxFileBytes, files: 1, fields: 0, parts: 2, headerPairs: 20 },
  })

  // Valida el archivo sin escribir productos. Si no tiene errores, guarda un "lote" pendiente para confirmar.
  app.post('/imports/products/dry-run', async (req) => {
    if (!req.isMultipart()) throw missingField('archivo')
    const file = await req.file()
    if (!file) throw missingField('archivo')
    if (!/\.xlsx$/i.test(file.filename)) { file.file.resume(); throw unsupportedFile() }
    const buffer = await file.toBuffer() // lanza 413 si supera IMPORT_MAX_FILE_BYTES
    return service.dryRun(db, req.admin, buffer, config)
  })

  // Aplica el lote ya validado (no vuelve a leer el archivo). Es idempotente: un segundo commit responde 409.
  app.post('/imports/products/:batchId/commit', { schema: { params: batchIdParam } },
    async (req) => service.commitBatch(db, req.admin, batchIdOf(req)))

  app.delete('/imports/products/:batchId', { schema: { params: batchIdParam } }, async (req, reply) => {
    await service.cancelBatch(db, req.admin, batchIdOf(req))
    return reply.status(204).send()
  })

  app.get('/imports/products/template', async (_req, reply) => {
    return reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', 'attachment; filename="plantilla-productos.xlsx"')
      .send(await buildTemplate(await listCategories(db)))
  })

  // Exporta los productos activos con el formato de la plantilla (por categoría, nombre y marca).
  app.get('/imports/products/export', async (_req, reply) => {
    const [categories, products] = await Promise.all([listCategories(db), listActiveForExport(db)])
    const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
    return reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', `attachment; filename="productos-${day}.xlsx"`)
      .send(await buildProductsExport(categories, products))
  })
}
