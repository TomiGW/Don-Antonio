import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { ApiError, api, refreshSession, setAccessToken, setSessionLostHandler } from '../api/client'

// El access token vive solo en memoria. Al recargar la pagina se recupera con la cookie httpOnly
// del refresh token (POST /auth/refresh), por eso existe el estado `loading`.
interface AuthState {
  token: string | null
  loading: boolean
  login: (usuario: string, clave: string) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

/** Mantiene la sesión: la recupera al cargar la página y expone `login`/`logout` a toda la app. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setSessionLostHandler(() => setToken(null))
    let cancelled = false
    refreshSession()
      .then((t) => { if (!cancelled) setToken(t) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true; setSessionLostHandler(null) }
  }, [])

  const login = useCallback(async (usuario: string, clave: string) => {
    if (!usuario || !clave) throw new Error('Completá usuario y contraseña')
    const r = await api<{ accessToken: string }>('POST', '/auth/login', { username: usuario, password: clave })
    setAccessToken(r.accessToken)
    setToken(r.accessToken)
  }, [])

  const logout = useCallback(async () => {
    try { await api('POST', '/auth/logout') } catch (e) { if (!(e instanceof ApiError)) throw e }
    setAccessToken(null)
    setToken(null)
  }, [])

  return <AuthContext.Provider value={{ token, loading, login, logout }}>{children}</AuthContext.Provider>
}

/** Acceso a la sesión desde cualquier componente (debe estar dentro de `AuthProvider`). */
// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth fuera de AuthProvider')
  return ctx
}
