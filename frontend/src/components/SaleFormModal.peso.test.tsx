import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { producto } from '../test/fixtures'
import { formatMoney } from '../utils/format'

vi.mock('../api/products', async (orig) => ({
  ...(await orig<typeof import('../api/products')>()),
  suggestProducts: vi.fn(),
  notifyProductsChanged: vi.fn(),
}))
vi.mock('../api/labels', async (orig) => ({
  ...(await orig<typeof import('../api/labels')>()),
  previewLabel: vi.fn(),
}))

import { previewLabel } from '../api/labels'
import { suggestProducts } from '../api/products'
import SaleFormModal from './SaleFormModal'

// El tramo lo decide el backend: acá se simulan sus respuestas (100 g a $888,89; desde 250 g, a $722,22).
const PRECIOS: Record<number, number> = {
  249: 2213.34, // 249 g x 888,89 / 100
  250: 1805.55, // 250 g x 722,22 / 100
}

type Respuesta = Awaited<ReturnType<typeof previewLabel>>
const respuesta = (gramos: number): Respuesta => ({ precio: PRECIOS[gramos] } as Respuesta)

beforeEach(() => {
  vi.mocked(suggestProducts).mockReset().mockResolvedValue({
    items: [producto({ nombre: 'Jamón cocido', categoria: 'Fiambres', tipo: 'pesable', precio: null, precio_100g: 888.89, precio_250g: 722.22 })],
  })
  vi.mocked(previewLabel).mockReset().mockImplementation(async (req) => respuesta(req.peso_g!))
})

const plano = (s: string) => s.replace(/\s+/g, ' ').trim()
const subtotal = () => plano(document.querySelector('.carrito-subtotal')!.textContent!)
const total = () => plano(document.querySelector('.carrito-total strong')!.textContent!)
const pesos = (n: number) => plano(formatMoney(n))
const registrar = () => screen.getByRole('button', { name: 'Registrar venta' })

/** Carrito con un fiambre, pago con débito (así "Registrar venta" solo depende del precio). */
async function carritoConFiambre() {
  const user = userEvent.setup()
  render(<SaleFormModal onClose={vi.fn()} />)
  await user.type(screen.getByLabelText('Agregar producto (nombre o código)'), 'jam')
  await user.click(await screen.findByRole('button', { name: /Jamón cocido/ }))
  await user.selectOptions(screen.getByLabelText('Forma de pago'), 'debito')
  const peso = screen.getByLabelText('Peso (g)')
  const pesar = async (gramos: string) => {
    await user.clear(peso)
    await user.type(peso, gramos)
  }
  return { pesar }
}

describe('venta por peso: límite de 250 g', () => {
  it('249 g pide el precio con 249 g y muestra esa tarifa; 250 g cambia a la otra', async () => {
    const { pesar } = await carritoConFiambre()

    await pesar('249')
    await waitFor(() => expect(subtotal()).toBe(pesos(2213.34)))
    expect(previewLabel).toHaveBeenLastCalledWith({ codigo: '1001', peso_g: 249 })
    expect(total()).toBe(pesos(2213.34))

    await pesar('250')
    await waitFor(() => expect(subtotal()).toBe(pesos(1805.55)))
    expect(previewLabel).toHaveBeenLastCalledWith({ codigo: '1001', peso_g: 250 })
    expect(total()).toBe(pesos(1805.55))
  })

  it('al pasar de 249 a 250 g no queda el precio anterior mientras llega el nuevo', async () => {
    let responder250!: () => void
    vi.mocked(previewLabel).mockImplementation((req) =>
      req.peso_g === 250
        ? new Promise<Respuesta>((resolve) => { responder250 = () => resolve(respuesta(250)) })
        : Promise.resolve(respuesta(req.peso_g!)))
    const { pesar } = await carritoConFiambre()
    await pesar('249')
    await waitFor(() => expect(subtotal()).toBe(pesos(2213.34)))

    await pesar('250')
    // Antes de que salga el pedido y con el pedido en vuelo.
    expect(subtotal()).toBe('—')
    expect(total()).toBe(pesos(0))
    expect(registrar()).toBeDisabled()
    await waitFor(() => expect(previewLabel).toHaveBeenLastCalledWith({ codigo: '1001', peso_g: 250 }))
    expect(subtotal()).toBe('—')
    expect(registrar()).toBeDisabled()

    await act(async () => responder250())
    expect(subtotal()).toBe(pesos(1805.55))
    expect(registrar()).toBeEnabled()
  })

  it('una respuesta de 249 g que llega tarde no pisa la tarifa de 250 g', async () => {
    let responder249!: () => void
    vi.mocked(previewLabel).mockImplementation((req) =>
      req.peso_g === 249
        ? new Promise<Respuesta>((resolve) => { responder249 = () => resolve(respuesta(249)) })
        : Promise.resolve(respuesta(req.peso_g!)))
    const { pesar } = await carritoConFiambre()
    await pesar('249')
    await waitFor(() => expect(previewLabel).toHaveBeenLastCalledWith({ codigo: '1001', peso_g: 249 }))

    await pesar('250')
    await waitFor(() => expect(subtotal()).toBe(pesos(1805.55)))
    await act(async () => responder249())

    expect(subtotal()).toBe(pesos(1805.55))
    expect(total()).toBe(pesos(1805.55))
  })
})
