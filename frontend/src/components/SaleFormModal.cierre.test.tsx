import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { producto } from '../test/fixtures'

vi.mock('../api/products', async (orig) => ({
  ...(await orig<typeof import('../api/products')>()),
  suggestProducts: vi.fn(),
  notifyProductsChanged: vi.fn(),
}))
vi.mock('../api/sales', async (orig) => ({
  ...(await orig<typeof import('../api/sales')>()),
  createSale: vi.fn(),
  listSales: vi.fn(),
  notifySalesChanged: vi.fn(),
  previewReceipt: vi.fn(() => new Promise(() => {})),
}))

import { suggestProducts } from '../api/products'
import { createSale, listSales } from '../api/sales'
import { ventaDemo } from '../test/ventas'
import Ventas from '../pages/Ventas'
import SaleFormModal from './SaleFormModal'

let resolver!: () => Promise<void>
let rechazar!: () => Promise<void>

beforeEach(() => {
  vi.mocked(suggestProducts).mockReset().mockResolvedValue({ items: [producto({ precio: 1500 })] })
  vi.mocked(listSales).mockReset().mockResolvedValue({ items: [], total: 0 })
  vi.mocked(createSale).mockReset().mockImplementation(() => new Promise((ok, mal) => {
    resolver = () => act(async () => ok(ventaDemo()))
    rechazar = () => act(async () => mal(new ApiError(409, 'SIN_STOCK', 'No hay stock suficiente.')))
  }))
})

type Usuario = ReturnType<typeof userEvent.setup>

const dialogo = () => screen.getByRole('dialog', { name: 'Nueva venta' })
const boton = (name: string) => screen.getByRole('button', { name })
const equis = () => dialogo().querySelector<HTMLButtonElement>('.modal-head .icon-btn')!

const VIAS: [string, (user: Usuario) => Promise<void>][] = [
  ['Escape', (user) => user.keyboard('{Escape}')],
  ['la ×', (user) => user.click(equis())],
  ['clic afuera', (user) => user.click(dialogo().parentElement!)],
  ['Cancelar', (user) => user.click(boton('Cancelar'))],
]

/** Carrito con una unidad y el pago justo, listo para registrar. */
async function cargar(user: Usuario) {
  await user.type(screen.getByLabelText('Agregar producto (nombre o código)'), 'que')
  await user.click(await screen.findByRole('button', { name: /Queso cremoso/ }))
  await user.type(screen.getByLabelText('Paga con', { selector: 'input' }), '2000')
}

async function abrir() {
  const onClose = vi.fn()
  const user = userEvent.setup()
  render(<StrictMode><SaleFormModal onClose={onClose} /></StrictMode>)
  return { user, onClose }
}

describe('Nueva venta: cierre sin estar guardando', () => {
  it.each(VIAS)('con el carrito cargado, %s cierra directo, sin confirmación', async (_via, cerrar) => {
    const { user, onClose } = await abrir()
    await cargar(user)
    await cerrar(user)
    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
  })
})

describe('Nueva venta: mientras guarda no se puede cerrar', () => {
  async function guardando() {
    const r = await abrir()
    await cargar(r.user)
    await r.user.click(boton('Registrar venta'))
    expect(boton('Guardando…')).toBeDisabled()
    return r
  }

  it.each(VIAS)('%s no cierra; al terminar bien se cierra solo, una vez', async (_via, cerrar) => {
    const { user, onClose } = await guardando()
    expect(equis()).toBeDisabled()
    expect(boton('Cancelar')).toBeDisabled()
    await cerrar(user)
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    await resolver()
    expect(onClose).toHaveBeenCalledOnce()
    expect(createSale).toHaveBeenCalledOnce()
  })

  it.each(VIAS)('%s no cierra; si falla, muestra el error y esa vía vuelve a funcionar', async (_via, cerrar) => {
    const { user, onClose } = await guardando()
    await cerrar(user)
    expect(onClose).not.toHaveBeenCalled()
    await rechazar()
    expect(screen.getByRole('alert')).toHaveTextContent('No hay stock suficiente.')
    expect(equis()).toBeEnabled()
    expect(boton('Cancelar')).toBeEnabled()
    await cerrar(user)
    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
  })

  it('al terminar bien desde la página, el foco vuelve a "Nueva venta"', async () => {
    const user = userEvent.setup()
    render(<Ventas />)
    const nueva = await screen.findByRole('button', { name: 'Nueva venta' })
    await user.click(nueva)
    await cargar(user)
    await user.click(boton('Registrar venta'))
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await resolver()
    await user.click(boton('Ahora no')) // tras el alta se ofrece la factura
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(nueva).toHaveFocus()
  })
})
