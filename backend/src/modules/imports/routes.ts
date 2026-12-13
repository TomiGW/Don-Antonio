import multipart from '@fastify/multipart'
import type { FastifyInstance } from 'fastify'
import type { Config } from '../../config.js'
import type { Db } from '../../db/db.js'
import { AppError, badRequest } from '../../errors.js'
import { buildTemplate } from '../../excel/template.js'
import * as svc from './service.js'

const idParam = { type: 'object', required: ['batchId'], properties: { batchId: { type: 'string', format: 'uuid' } } }
const unsupported = () => new AppError(415, 'UNSUPPORTED_FILE', svc.UNSUPPORTED_MSG)

export async function importRoutes(app: FastifyInstance, opts: { db: Db; config: Config }) {
  const { db, config } = opts
  app.addHook('onRequest', async (req) => app.authenticate(req))
  await app.register(multipart, {
    limits: { fileSize: config.importMaxFileBytes, files: 1, fields: 0, parts: 2, headerPairs: 20 },
  })

  app.post('/imports/products/dry-run', async (req) => {
    if (!req.isMultipart()) throw badRequest('Falta cargar el siguiente dato: \'archivo\'.')
    const file = await req.file()
    if (!file) throw badRequest('Falta cargar el siguiente dato: \'archivo\'.')
    if (!/\.xlsx$/i.test(file.filename)) { file.file.resume(); throw unsupported() }
    const buffer = await file.toBuffer() // lanza 413 si supera IMPORT_MAX_FILE_BYTES
    return svc.dryRun(db, req.admin, buffer, config)
  })

  app.post('/imports/products/:batchId/commit', { schema: { params: idParam } },
    async (req) => svc.commitBatch(db, req.admin, (req.params as { batchId: string }).batchId))

  app.delete('/imports/products/:batchId', { schema: { params: idParam } }, async (req, reply) => {
    await svc.cancelBatch(db, req.admin, (req.params as { batchId: string }).batchId)
    return reply.status(204).send()
  })

  app.get('/imports/products/template', async (_req, reply) => {
    return reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', 'attachment; filename="plantilla-productos.xlsx"')
      .send(await buildTemplate())
  })
}
