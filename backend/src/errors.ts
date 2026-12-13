import type { FastifyError, FastifyInstance } from 'fastify'
import { invalidMsg, missingMsg } from './domain/validation.js'

export interface ErrorDetail { field?: string; row?: number; code?: string; message: string }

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

/** Traduce errores de validación de schema (Ajv) a los mensajes del documento de requisitos. */
function ajvDetails(err: FastifyError): ErrorDetail[] {
  const out: ErrorDetail[] = []
  for (const v of (err.validation ?? []) as any[]) {
    const params = v.params ?? {}
    let field: string = (v.instancePath as string)?.split('/').filter(Boolean).pop() ?? ''
    if (v.keyword === 'required') { field = params.missingProperty; out.push({ field, code: 'MISSING', message: missingMsg(field) }); continue }
    if (v.keyword === 'additionalProperties') field = params.additionalProperty
    out.push({ field, code: 'INVALID', message: invalidMsg(field || 'solicitud') })
  }
  return out
}

export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err: FastifyError | AppError, req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({ error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } })
    }
    const fe = err as FastifyError
    if (fe.validation) {
      const details = ajvDetails(fe)
      return reply.status(400).send({ error: { code: 'VALIDATION', message: details[0]?.message ?? 'Solicitud inválida.', details } })
    }
    if (fe.statusCode === 413 || fe.code === 'FST_ERR_CTP_BODY_TOO_LARGE' || fe.code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.status(413).send({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'El archivo o la solicitud supera el tamaño permitido.' } })
    }
    if (fe.statusCode && fe.statusCode >= 400 && fe.statusCode < 500) {
      return reply.status(fe.statusCode).send({ error: { code: 'BAD_REQUEST', message: 'Solicitud inválida.' } })
    }
    req.log.error({ err }, 'error no controlado') // nunca se devuelve el detalle al cliente
    return reply.status(500).send({ error: { code: 'INTERNAL', message: 'Error interno del servidor.' } })
  })
  app.setNotFoundHandler((req, reply) => (app as { spaFallback?: boolean }).spaFallback && req.method === 'GET' && !req.url.startsWith('/api/') && req.url !== '/health' ? reply.sendFile('index.html') : reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Recurso inexistente.' } }))
}
