/** Rutas HTTP de ventas (`/api/v1/sales...`). Las ventas no se editan: solo se crean, se listan, se borran y se imprime su comprobante. */
import type { FastifyInstance } from 'fastify'
import type { Db } from '../../db/db.js'
import { requireAuth } from '../../http/schemas.js'
import type { Printer } from '../../printing/printer.js'
import * as service from './service.js'

/** Valor escalar cualquiera: el tipo y formato reales los valida `validateSaleInput`. */
const scalar = { type: ['string', 'number', 'boolean', 'null'], maxLength: 200 }

const listQuery = {
  type: 'object', additionalProperties: false,
  properties: {
    limit: { type: 'string', pattern: '^([1-9]\\d?|1\\d\\d|200)$' }, // 1..200
    offset: { type: 'string', pattern: '^\\d{1,9}$' },
  },
}
/** `devolver_stock` llega como texto (no hay coerción de tipos); si falta, se devuelve el stock. */
const deleteQuery = { type: 'object', additionalProperties: false, properties: { devolver_stock: { type: 'string', enum: ['true', 'false'] } } }
const saleParam = { type: 'object', required: ['id'], properties: { id: { type: 'string', pattern: '^V-\\d{1,12}$' } } }

const DEFAULT_PAGE_SIZE = 50

export async function saleRoutes(app: FastifyInstance, opts: { db: Db; printer: Printer }) {
  const { db, printer } = opts
  requireAuth(app)

  app.post('/sales', {
    schema: {
      body: {
        type: 'object', additionalProperties: false,
        properties: {
          items: { type: 'array', maxItems: 100, items: { type: 'object', additionalProperties: false, properties: { codigo: scalar, cantidad: scalar } } },
          forma_pago: scalar, pago_cliente: scalar,
        },
      },
    },
  }, async (req) => service.createSale(db, req.admin, req.body as Record<string, unknown>))

  app.get('/sales', { schema: { querystring: listQuery } }, async (req) => {
    const { limit, offset } = req.query as { limit?: string; offset?: string }
    return service.listSales(db, { limit: limit ? Number(limit) : DEFAULT_PAGE_SIZE, offset: offset ? Number(offset) : 0 })
  })

  app.get('/sales/stats', async () => service.salesStats(db))

  app.get('/sales/export', async (_req, reply) => reply
    .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .header('content-disposition', 'attachment; filename="historial-de-ventas.xlsx"')
    .send(await service.exportSales(db)))

  app.get('/sales/:id/receipt', { schema: { params: saleParam } },
    async (req) => service.previewReceipt(db, (req.params as { id: string }).id))

  // Sin cuerpo: el comprobante se arma solo con lo guardado de la venta.
  app.post('/sales/:id/receipt', {
    schema: { params: saleParam },
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, // evita saturar la impresora
  }, async (req) => service.printReceipt(db, printer, req.admin, (req.params as { id: string }).id, req.log))

  app.delete('/sales/:id', { schema: { params: saleParam, querystring: deleteQuery } }, async (req) => {
    const { devolver_stock } = req.query as { devolver_stock?: 'true' | 'false' }
    return service.deleteSale(db, req.admin, (req.params as { id: string }).id, devolver_stock !== 'false')
  })
}
