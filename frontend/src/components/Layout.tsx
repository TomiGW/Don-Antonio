import { NavLink, Outlet, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { FEATURES } from '../features'
import AddMenu from './AddMenu'
import ThemeToggle from './ThemeToggle'

/** Entradas del menú lateral (solo las pantallas habilitadas en `features.ts`). */
const links = [
  { to: '/', label: 'Panel principal', enabled: FEATURES.dashboard },
  { to: '/ventas', label: 'Ventas', enabled: FEATURES.ventas },
  { to: '/productos', label: 'Productos', enabled: FEATURES.productos },
  { to: '/calculadora', label: 'Calculadora', enabled: FEATURES.calculadora },
].filter((l) => l.enabled)

/** Estructura común de las pantallas internas: menú lateral, barra superior y botón "+". Redirige al login si no hay sesión. */
export default function Layout() {
  const { token, loading, logout } = useAuth()
  if (loading) return null
  if (!token) return <Navigate to="/login" replace />

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-logo" src="/logo.png" alt="" width={128} height={128} />
          <strong>Don Antonio</strong>
          <span>FIAMBRES Y ALMACÉN</span>
        </div>
        <nav className="nav">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.to === '/'}>
              {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">Amor de familia.</div>
      </aside>
      <main className="main">
        <div className="topbar">
          {FEATURES.busquedaGlobal ? (
            <input className="search" type="search" placeholder="Buscar productos, tickets o distribuidores" />
          ) : (
            <div className="topbar-spacer" />
          )}
          <ThemeToggle />
          <button className="btn secundario" onClick={() => void logout()}>Salir</button>
        </div>
        <Outlet />
      </main>
      <AddMenu />
    </div>
  )
}
