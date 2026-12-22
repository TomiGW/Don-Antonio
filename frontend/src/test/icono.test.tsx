import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import indexHtml from '../../index.html?raw'
import Layout from '../components/Layout'
import Login from '../pages/Login'

const sesion = vi.hoisted(() => ({ token: null as string | null }))
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ token: sesion.token, loading: false, login: vi.fn(), logout: vi.fn() }),
}))

/* Solo se usan las claves (rutas de los archivos que existen); no se importa el contenido. */
const publicos = Object.keys(import.meta.glob('../../public/*')).map((r) => r.replace('../../public', ''))
const iconosDespliegue = Object.keys(import.meta.glob('../../../despliegue/*.ico')).map((r) => r.split('/').pop())

describe('icono de la aplicacion', () => {
  it('el login muestra el logo antes del titulo', () => {
    sesion.token = null
    const { container } = render(<Login />, { wrapper: MemoryRouter })
    const logo = container.querySelector('img.login-logo')
    expect(logo).toHaveAttribute('src', '/logo.png')
    expect(logo?.nextElementSibling).toBe(screen.getByRole('heading', { name: 'Don Antonio' }))
  })

  it('la barra lateral muestra el logo justo arriba del nombre', () => {
    sesion.token = 'token-de-prueba'
    const { container } = render(<Layout />, { wrapper: MemoryRouter })
    const logo = container.querySelector('.sidebar .brand img')
    expect(logo).toHaveAttribute('src', '/logo.png')
    expect(logo?.nextElementSibling).toHaveTextContent('Don Antonio')
  })

  it('existen los archivos publicos referenciados por la pagina', () => {
    const icono = /<link rel="icon" href="([^"]+)"/.exec(indexHtml)?.[1]
    expect(icono).toBe('/favicon.ico')
    expect(publicos).toContain(icono)
    expect(publicos).toContain('/logo.png')
    expect(indexHtml).not.toContain('favicon.svg')
  })

  it('existe el icono que usan los accesos directos del instalador', () => {
    expect(iconosDespliegue).toContain('don-antonio.ico')
  })
})
