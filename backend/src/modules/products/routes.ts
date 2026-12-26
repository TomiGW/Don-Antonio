/** Rutas HTTP de productos (`/api/v1/products...`). Solo validan la entrada y delegan en `service.ts`. */
import type { FastifyInstance } from 'fastify'
import type { Db } from '../../db/db.js'
import { codigoParam, NO_CONTROL_CHARS, requireAuth } from '../../http/schemas.js'
import * as service from './service.js'

const MAX_STOCK = 1_000_000

/** Valor escalar cualquiera: el tipo y formato reales los valida `validateProductInput` (mensajes del documento de requisitos). */
const scalar = { type: ['string', 'number', 'boolean', 'null'], maxLength: 200 }

/** Campos del catálogo, comunes a la carga manual y a la edición. */
const catalogFields = {
  nombre: scalar, marca: scalar, descripcion: scalar, categoria: scalar, tipo: scalar, precio: scalar, precio_100g: scalar, precio_250g: scalar,
  precio_costo: scalar, es_oferta: scalar,
  peso_pieza_kg: scalar, merma_pct: scalar, margen_kg_pct: scalar, margen_menor_250_pct: scalar, margen_desde_250_pct: scalar,
}

/** Los query params llegan como string (no hay coerción de tipos): se validan por patrón y se convierten en el handler. */
const listQuery = {
  type: 'object', additionalProperties: false,
  properties: {
    q: { type: 'string', maxLength: 80, pattern: '^[^\\u0000-\\u001f\\u007f]*$' },
    limit: { type: 'string', pattern: '^([1-9]\\d?|1\\d\\d|200)$' }, // 1..200
    offset: { type: 'string', pattern: '^\\d{1,9}$' },
  },
}
const suggestQuery = {
  type: 'object', required: ['q'], additionalProperties: false,
  properties: { q: { type: 'string', minLength: 1, maxLength: 80, pattern: NO_CONTROL_CHARS } },
}

const DEFAULT_PAGE_SIZE = 50

export async function productRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts
  requireAuth(app)

  // Carga manual: sin `codigo` crea; con `codigo` actualiza y suma stock.
  app.post('/products', {
    schema: { body: { type: 'object', additionalProperties: false, properties: { codigo: scalar, ...catalogFields, cantidad: scalar, distribuidor: scalar } } },
  }, async (req) => service.manualLoad(db, req.admin, req.body as Record<string, unknown>))

  // Calculadora: precio sugerido para mostrar. No lee ni escribe productos.
  app.post('/products/price-preview', {
    schema: { body: { type: 'object', additionalProperties: false, properties: {
      modalidad: scalar, precio_costo: scalar, peso_pieza_kg: scalar, merma_pct: scalar, margen_pct: scalar,
      margen_kg_pct: scalar, margen_menor_250_pct: scalar, margen_desde_250_pct: scalar,
    } } },
  }, async (req) => service.previewPrice(req.body as Record<string, unknown>))

  app.get('/products', { schema: { querystring: listQuery } }, async (req) => {
    const { q, limit, offset } = req.query as { q?: string; limit?: string; offset?: string }
    return service.listProducts(db, { q, limit: limit ? Number(limit) : DEFAULT_PAGE_SIZE, offset: offset ? Number(offset) : 0 })
  })

  app.get('/products/suggest', { schema: { querystring: suggestQuery } },
    async (req) => service.suggest(db, (req.query as { q: string }).q))

  app.patch('/products/:codigo/stock', {
    schema: {
      params: codigoParam,
      body: { type: 'object', required: ['stock'], additionalProperties: false, properties: { stock: { type: 'integer', minimum: 0, maximum: MAX_STOCK } } },
    },
  }, async (req) => service.adjustStock(db, req.admin, codeParam(req), (req.body as { stock: number }).stock))

  app.patch('/products/:codigo', {
    schema: { params: codigoParam, body: { type: 'object', additionalProperties: false, minProperties: 1, properties: catalogFields } },
  }, async (req) => service.editProduct(db, req.admin, codeParam(req), req.body as Record<string, unknown>))

  app.delete('/products', {
    schema: { body: { type: 'object', required: ['codes'], additionalProperties: false,
      properties: { codes: { type: 'array', minItems: 1, maxItems: 500, items: { type: 'string', maxLength: 64 } } } } },
  }, async (req) => service.deleteProducts(db, req.admin, (req.body as { codes: string[] }).codes))
}

/** Código de la URL en mayúsculas (los códigos se guardan siempre en mayúsculas). */
const codeParam = (req: { params: unknown }) => (req.params as { codigo: string }).codigo.toUpperCase()
