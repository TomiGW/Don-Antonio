/** Piezas de schema JSON y hooks compartidos por todas las rutas de la API. */
import type { FastifyInstance } from 'fastify'
import { PRODUCT_CODE_PATTERN } from '../domain/validation.js'

/** Texto sin caracteres de control (evita inyectar saltos de línea/comandos en logs, etiquetas y búsquedas). */
export const NO_CONTROL_CHARS = '^[^\\u0000-\\u001f\\u007f]+$'

/** Parámetro de ruta `:codigo` de un producto. */
export const codigoParam = {
  type: 'object', required: ['codigo'],
  properties: { codigo: { type: 'string', pattern: PRODUCT_CODE_PATTERN } },
}

/** Exige un access token válido en todas las rutas del plugin. Corre antes de validar el body. */
export function requireAuth(app: FastifyInstance) {
  app.addHook('onRequest', async (req) => app.authenticate(req))
}
