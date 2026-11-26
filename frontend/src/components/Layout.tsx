import { NavLink, Outlet, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'

const links = [
  { to: '/', label: 'Panel principal' },
  { to: '/ventas', label: 'Ventas' },
  { to: '/ingresos', label: 'Ingresos de stock' },
  { to: '/productos', label: 'Productos' },
]

export default function Layout() {
  const { token, logout } = useAuth()
  if (!token) return <Navigate to="/login" replace />

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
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
        <div className="sidebar-foot">Local familiar · Marítimo, Argentina</div>
      </aside>
      <main className="main">
        <div className="topbar">
          <input className="search" type="search" placeholder="Buscar productos, tickets o distribuidores" />
          <button className="btn secundario" onClick={logout}>Salir</button>
        </div>
        <Outlet />
      </main>
    </div>
  )
}
