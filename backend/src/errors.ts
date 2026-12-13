/**
 * Errores de la API y su traducción a respuestas HTTP.
 *
 * Todas las respuestas de error tienen la forma `{ error: { code, message, details? } }`.
 * Los mensajes de validación siguen el documento de requisitos (ver `domain/validation.ts`).
 */
import type { FastifyError, FastifyInstance } from 'fastify'
import { invalidMsg, missingMsg } from './domain/validation.js'

/** Detalle de un error de validación: qué campo (y fila, en cargas masivas) falló. */
export interface ErrorDetail { field?: string; row?: number; code?: string; message: string }

/** Error "esperado" con status HTTP y código estable para el frontend. Los mensajes se muestran al usuario. */
export class AppError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public details?: ErrorDetail[],
  ) { super(message) }
}

export const badRequest = (message: string, details?: ErrorDetail[]) => new AppError(400, 'VALIDATION', message, details)
export const unauthorized = (message = 'No autorizado.') => new AppError(401, 'UNAUTHORIZED', message)
export const notFound = (message: string) => new AppError(404, 'NOT_FOUND', message)
export const conflict = (code: string, message: string, details?: ErrorDetail[]) => new AppError(409, code, message, details)
export const unprocessable = (code: string, message: string, details?: ErrorDetail[]) => new AppError(422, code, message, details)

/** 400 "Falta cargar el siguiente dato: 'campo'." */
export function missingField(field: string): AppError {
  const message = missingMsg(field)
  return badRequest(message, [{ field, code: 'MISSING', message }])
}

/** 400 "El valor cargado en 'campo' es incorrecto." (con una aclaración opcional al final). */
export function invalidField(field: string, hint = ''): AppError {
  const message = hint ? `${invalidMsg(field)} ${hint}` : invalidMsg(field)
  return badRequest(message, [{ field, code: 'INVALID', message }])
}

/** Traduce los errores de validación de schema (Ajv) a los mensajes del documento de requisitos. */
function ajvDetails(err: FastifyError): ErrorDetail[] {
  const details: ErrorDetail[] = []
  for (const v of (err.validation ?? []) as any[]) {
    const params = v.params ?? {}
    let field: string = (v.instancePath as string)?.split('/').filter(Boolean).pop() ?? ''
    if (v.keyword === 'required') {
      field = params.missingProperty
      details.push({ field, code: 'MISSING', message: missingMsg(field) })
      continue
    }
    if (v.keyword === 'additionalProperties') field = params.additionalProperty
    details.push({ field, code: 'INVALID', message: invalidMsg(field || 'solicitud') })
  }
  return details
}

const sendError = (status: number, code: string, message: string, details?: ErrorDetail[]) =>
  ({ status, body: { error: { code, message, ...(details ? { details } : {}) } } })

/**
 * Registra el manejo global de errores y de rutas inexistentes.
 * @param opts.serveFrontend si es true, los GET a rutas que no son de la API devuelven `index.html`
 *   (el router del frontend resuelve /productos, /ventas, etc.).
 */
export function registerErrorHandler(app: FastifyInstance, opts: { serveFrontend?: boolean } = {}) {
  app.setErrorHandler((err: FastifyError | AppError, req, reply) => {
    let out: ReturnType<typeof sendError>
    const fe = err as FastifyError
    if (err instanceof AppError) out = sendError(err.statusCode, err.code, err.message, err.details)
    else if (fe.validation) {
      const details = ajvDetails(fe)
      out = sendError(400, 'VALIDATION', details[0]?.message ?? 'Solicitud inválida.', details)
    } else if (fe.statusCode === 413 || fe.code === 'FST_ERR_CTP_BODY_TOO_LARGE' || fe.code === 'FST_REQ_FILE_TOO_LARGE') {
      out = sendError(413, 'PAYLOAD_TOO_LARGE', 'El archivo o la solicitud supera el tamaño permitido.')
    } else if (fe.statusCode && fe.statusCode >= 400 && fe.statusCode < 500) {
      out = sendError(fe.statusCode, 'BAD_REQUEST', 'Solicitud inválida.')
    } else {
      req.log.error({ err }, 'error no controlado') // nunca se devuelve el detalle al cliente
      out = sendError(500, 'INTERNAL', 'Error interno del servidor.')
    }
    return reply.status(out.status).send(out.body)
  })

  const isApiRequest = (url: string) => url.startsWith('/api/') || url === '/health'
  app.setNotFoundHandler((req, reply) => {
    if (opts.serveFrontend && req.method === 'GET' && !isApiRequest(req.url)) return reply.sendFile('index.html')
    const out = sendError(404, 'NOT_FOUND', 'Recurso inexistente.')
    return reply.status(out.status).send(out.body)
  })
}
