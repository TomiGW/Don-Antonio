import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import temaJs from '../../public/tema.js?raw'
import Login from '../pages/Login'
import ThemeToggle from './ThemeToggle'

const login = vi.hoisted(() => vi.fn())
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ token: null, login }) }))

const CLAVE = 'don-antonio:tema'
const interruptor = () => screen.getByRole('switch', { name: 'Modo noche' })
/** Lo que hace el navegador al cargar la página. */
const cargarPagina = () => new Function(temaJs)()

beforeEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.tema
  login.mockReset().mockResolvedValue(undefined)
})
afterEach(() => vi.restoreAllMocks())

describe('modo noche', () => {
  it('arranca en claro, sin mirar la preferencia del sistema', () => {
    cargarPagina()
    render(<ThemeToggle />)
    expect(interruptor()).toHaveAttribute('aria-checked', 'false')
    expect(interruptor()).toHaveAttribute('title', 'Modo noche')
    expect(document.documentElement.dataset.tema).toBeUndefined()
  })

  it('alterna el tema y guarda la preferencia', async () => {
    const user = userEvent.setup()
    render(<ThemeToggle />)
    await user.click(interruptor())
    expect(interruptor()).toHaveAttribute('aria-checked', 'true')
    expect(document.documentElement.dataset.tema).toBe('oscuro')
    expect(localStorage.getItem(CLAVE)).toBe('oscuro')
    await user.click(interruptor())
    expect(document.documentElement.dataset.tema).toBe('claro')
    expect(localStorage.getItem(CLAVE)).toBe('claro')
  })

  it('al recargar recupera el modo oscuro guardado', () => {
    localStorage.setItem(CLAVE, 'oscuro')
    cargarPagina()
    render(<ThemeToggle />)
    expect(document.documentElement.dataset.tema).toBe('oscuro')
    expect(interruptor()).toHaveAttribute('aria-checked', 'true')
  })

  it('sin localStorage disponible no se rompe', async () => {
    const bloqueado = () => { throw new DOMException('bloqueado', 'SecurityError') }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(bloqueado)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(bloqueado)
    expect(cargarPagina).not.toThrow()
    render(<ThemeToggle />)
    await userEvent.setup().click(interruptor())
    expect(interruptor()).toHaveAttribute('aria-checked', 'true')
  })

  it('en el login está junto a "Ingresar" y Enter sigue enviando el formulario', async () => {
    const user = userEvent.setup()
    render(<Login />, { wrapper: MemoryRouter })
    expect(interruptor().nextElementSibling).toBe(screen.getByRole('button', { name: 'Ingresar' }))
    expect(interruptor()).toHaveAttribute('type', 'button')
    await user.type(screen.getByLabelText('Contraseña'), 'clave{Enter}')
    expect(login).toHaveBeenCalledOnce()
    expect(interruptor()).toHaveAttribute('aria-checked', 'false')
  })
})
