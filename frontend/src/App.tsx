import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { FEATURES, HOME_PATH } from './features'
import { AuthProvider } from './auth/AuthContext'
import Layout from './components/Layout'
import Calculadora from './pages/Calculadora'
import Dashboard from './pages/Dashboard'
import Login from './pages/Login'
import Productos from './pages/Productos'
import Ventas from './pages/Ventas'

/** Rutas de la aplicación. Las pantallas se activan o desactivan en `features.ts`. */
export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route element={<Layout />}>
            {FEATURES.dashboard && <Route index element={<Dashboard />} />}
            {FEATURES.ventas && <Route path="ventas" element={<Ventas />} />}
            {FEATURES.productos && <Route path="productos" element={<Productos />} />}
            {FEATURES.calculadora && <Route path="calculadora" element={<Calculadora />} />}
            <Route path="*" element={<Navigate to={HOME_PATH} replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
