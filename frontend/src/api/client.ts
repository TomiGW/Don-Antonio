const BASE = '/api/v1'

export interface ErrorDetail { field?: string; row?: number; code?: string; message: string }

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

export function setAccessToken(t: string | null) { accessToken = t }
export function setSessionLostHandler(fn: (() => void) | null) { onSessionLost = fn }

async function toApiError(res: Response): Promise<ApiError> {
  try {
    const body = await res.json()
    const e = body?.error
    if (e?.message) return new ApiError(res.status, e.code ?? 'ERROR', e.message, e.details ?? [])
  } catch { /* cuerpo vacío o no JSON */ }
  return new ApiError(res.status, 'ERROR', 'No se pudo completar la operación.')
}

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

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await request(method, path, body)
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
}

export async function apiBlob(path: string): Promise<Blob> {
  return (await request('GET', path)).blob()
}
