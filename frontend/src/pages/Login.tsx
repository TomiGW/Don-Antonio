import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import ThemeToggle from '../components/ThemeToggle'

/** Pantalla de ingreso del administrador. Si ya hay sesión, redirige al inicio. */
export default function Login() {
  const { token, login } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState('')

  if (token) return <Navigate to="/" replace />

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    try {
      await login(String(data.get('usuario')), String(data.get('clave')))
      navigate('/')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión')
    }
  }

  return (
    <div className="login-wrap">
      <form className="card login" onSubmit={onSubmit}>
        <img className="login-logo" src="/logo.png" alt="" width={144} height={144} />
        <h1>Don Antonio</h1>
        <label>
          Usuario
          <input name="usuario" autoComplete="username" />
        </label>
        <label>
          Contraseña
          <input name="clave" type="password" autoComplete="current-password" />
        </label>
        {error && <span className="error">{error}</span>}
        <div className="login-acciones">
          <ThemeToggle />
          <button className="btn ingresar" type="submit">Ingresar</button>
        </div>
      </form>
    </div>
  )
}
