import { ApiError } from '../api/client'

const UNEXPECTED_ERROR = 'Ocurrió un error inesperado.'

/** Texto para mostrarle al usuario: el mensaje del backend si lo hay, o uno genérico. */
export const errorMessage = (e: unknown, fallback = UNEXPECTED_ERROR) => (e instanceof ApiError ? e.message : fallback)

/** Errores de un formulario: uno por campo (primero de cada campo) y, si no hay de campo, uno general. */
export interface FormErrors { byField: Record<string, string>; general: string }

export function formErrorsFrom(e: unknown): FormErrors {
  if (!(e instanceof ApiError)) return { byField: {}, general: UNEXPECTED_ERROR }
  const byField: Record<string, string> = {}
  for (const detail of e.details) if (detail.field && !byField[detail.field]) byField[detail.field] = detail.message
  return { byField, general: Object.keys(byField).length ? '' : e.message }
}

/** Copia del objeto sin esa clave (para limpiar el error de un campo al editarlo). */
export function withoutKey(obj: Record<string, string>, key: string): Record<string, string> {
  if (!(key in obj)) return obj
  const { [key]: _removed, ...rest } = obj
  return rest
}
