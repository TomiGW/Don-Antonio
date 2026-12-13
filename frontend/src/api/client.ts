/**
 * Cliente HTTP de la API: agrega el access token, renueva la sesión con la cookie de refresh cuando
 * una request responde 401, y convierte los errores del backend en `ApiError`.
 */
const BASE = '/api/v1'

/** Detalle de un error de validación (campo y, en cargas masivas, fila). */
export interface ErrorDetail { field?: string; row?: number; code?: string; message: string }

/** Error devuelto por la API (o `status` 0 si no hubo conexión). `message` ya está listo para mostrarse al usuario. */
export class ApiError extends Error {
  status: number
  code: string
  details: ErrorDetail[]
  constructor(status: number, code: string, message: string, details: ErrorDetail[] = []) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

// El access token vive solo en memoria; el refresh token va en una cookie httpOnly que maneja el navegador.
let accessToken: string | null = null
let onSessionLost: (() => void) | null = null

export function setAccessToken(token: string | null) { accessToken = token }
/** Se llama cuando la sesión no se puede renovar (hay que volver al login). */
export function setSessionLostHandler(handler: (() => void) | null) { onSessionLost = handler }

async function toApiError(res: Response): Promise<ApiError> {
  try {
    const body = await res.json()
    const error = body?.error
    if (error?.message) return new ApiError(res.status, error.code ?? 'ERROR', error.message, error.details ?? [])
  } catch { /* cuerpo vacío o no JSON */ }
  return new ApiError(res.status, 'ERROR', 'No se pudo completar la operación.')
}

/** Una request cruda (sin reintentos). El body puede ser un objeto (JSON) o `FormData` (archivos). */
async function send(method: string, path: string, body: unknown, token: string | null): Promise<Response> {
  const headers: Record<string, string> = {}
  let payload: BodyInit | undefined
  if (body instanceof FormData) payload = body
  else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body) }
  if (token) headers.authorization = `Bearer ${token}`
  try {
    return await fetch(BASE + path, { method, headers, body: payload, credentials: 'include' })
  } catch {
    throw new ApiError(0, 'NETWORK', 'No se pudo conectar con el servidor.')
  }
}

/** Pide un access token nuevo con la cookie de refresh. Devuelve null si no hay sesión válida. */
export async function refreshSession(): Promise<string | null> {
  const res = await send('POST', '/auth/refresh', undefined, null)
  if (!res.ok) { accessToken = null; return null }
  accessToken = ((await res.json()) as { accessToken: string }).accessToken
  return accessToken
}

// Un solo refresh en vuelo aunque varias requests reciban 401 a la vez.
let refreshing: Promise<string | null> | null = null

/** Request con renovación automática del token si el servidor responde 401. */
async function request(method: string, path: string, body?: unknown): Promise<Response> {
  let res = await send(method, path, body, accessToken)
  if (res.status === 401 && !path.startsWith('/auth/')) {
    refreshing ??= refreshSession().finally(() => { refreshing = null })
    const fresh = await refreshing
    if (!fresh) { onSessionLost?.(); throw await toApiError(res) }
    res = await send(method, path, body, fresh)
  }
  if (!res.ok) throw await toApiError(res)
  return res
}

/** Llama a la API y devuelve el JSON (o `undefined` si responde 204). Lanza `ApiError` si falla. */
export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await request(method, path, body)
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
}

/** Descarga un archivo (p. ej. la plantilla Excel). */
export async function apiBlob(path: string): Promise<Blob> {
  return (await request('GET', path)).blob()
}
