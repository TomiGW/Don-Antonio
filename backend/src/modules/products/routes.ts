import type { FastifyInstance } from 'fastify'
import type { Db } from '../../db/db.js'
import * as svc from './service.js'

const scalar = { type: ['string', 'number', 'boolean', 'null'], maxLength: 200 }
const catalogProps = {
  nombre: scalar, marca: scalar, tipo: scalar, precio: scalar, precio_100g: scalar, precio_250g: scalar,
  precio_costo: scalar, es_oferta: scalar,
}
const codigoParam = {
  type: 'object', required: ['codigo'],
  properties: { codigo: { type: 'string', pattern: '^[A-Za-z0-9._-]{1,32}$' } },
}

export async function productRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts
  app.addHook('onRequest', async (req) => app.authenticate(req)) // antes de validar el body

  app.post('/products', {
    schema: { body: { type: 'object', additionalProperties: false, properties: { codigo: scalar, ...catalogProps, cantidad: scalar, distribuidor: scalar } } },
  }, async (req) => svc.manualLoad(db, req.admin, req.body as Record<string, unknown>))

  // Los query params llegan como string (sin coerción de tipos): se validan por patrón y se convierten acá.
  app.get('/products', {
    schema: { querystring: { type: 'object', additionalProperties: false, properties: {
      q: { type: 'string', maxLength: 80, pattern: '^[^\\u0000-\\u001f\\u007f]*$' },
      limit: { type: 'string', pattern: '^([1-9]\\d?|1\\d\\d|200)$' },
      offset: { type: 'string', pattern: '^\\d{1,9}$' },
    } } },
  }, async (req) => {
    const { q, limit, offset } = req.query as { q?: string; limit?: string; offset?: string }
    return svc.listProducts(db, { q, limit: limit ? Number(limit) : 50, offset: offset ? Number(offset) : 0 })
  })

  app.get('/products/suggest', {
    schema: { querystring: { type: 'object', required: ['q'], additionalProperties: false, properties: { q: { type: 'string', minLength: 1, maxLength: 80, pattern: '^[^\\u0000-\\u001f\\u007f]+$' } } } },
  }, async (req) => svc.suggest(db, (req.query as { q: string }).q))

  app.patch('/products/:codigo/stock', {
    schema: {
      params: codigoParam,
      body: { type: 'object', required: ['stock'], additionalProperties: false, properties: { stock: { type: 'integer', minimum: 0, maximum: 1_000_000 } } },
    },
  }, async (req) => svc.adjustStock(db, req.admin, (req.params as { codigo: string }).codigo.toUpperCase(), (req.body as { stock: number }).stock))

  app.patch('/products/:codigo', {
    schema: { params: codigoParam, body: { type: 'object', additionalProperties: false, minProperties: 1, properties: catalogProps } },
  }, async (req) => svc.editProduct(db, req.admin, (req.params as { codigo: string }).codigo.toUpperCase(), req.body as Record<string, unknown>))

  app.delete('/products', {
    schema: { body: { type: 'object', required: ['codes'], additionalProperties: false,
      properties: { codes: { type: 'array', minItems: 1, maxItems: 500, items: { type: 'string', maxLength: 64 } } } } },
  }, async (req) => svc.deleteProducts(db, req.admin, (req.body as { codes: string[] }).codes))
}
