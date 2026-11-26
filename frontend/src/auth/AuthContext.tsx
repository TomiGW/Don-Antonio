import { createContext, useContext, useState, type ReactNode } from 'react'

// TODO: reemplazar por la llamada real al backend (usuario administrador unico, auth por tokens).
// El token vive solo en memoria y se pierde al recargar. Con el backend, lo ideal es
// una cookie httpOnly + refresh token en lugar de guardarlo en JS.
interface AuthState {
  token: string | null
  login: (usuario: string, clave: string) => Promise<void>
  logout: () => void
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null)

  async function login(usuario: string, clave: string) {
    if (!usuario || !clave) throw new Error('Completá usuario y contraseña')
    setToken('token-de-prueba')
  }

  return (
    <AuthContext.Provider value={{ token, login, logout: () => setToken(null) }}>
      {children}
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth fuera de AuthProvider')
  return ctx
}
