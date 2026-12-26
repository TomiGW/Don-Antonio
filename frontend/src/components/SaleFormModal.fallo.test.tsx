import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { producto } from '../test/fixtures'

vi.mock('../api/products', async (orig) => ({
  ...(await orig<typeof import('../api/products')>()),
  suggestProducts: vi.fn(),
}))
vi.mock('../api/labels', async (orig) => ({
  ...(await orig<typeof import('../api/labels')>()),
  previewLabel: vi.fn(),
}))

import { previewLabel } from '../api/labels'
import { suggestProducts } from '../api/products'
import SaleFormModal from './SaleFormModal'

type Respuesta = Awaited<ReturnType<typeof previewLabel>>
const espera = { timeout: 3000 }
const registrar = () => screen.getByRole('button', { name: 'Registrar venta' })

beforeEach(() => {
  vi.mocked(suggestProducts).mockReset().mockResolvedValue({
    items: [producto({ nombre: 'Jamón cocido', categoria: 'Fiambres', tipo: 'pesable', precio: null, precio_100g: null, precio_250g: null })],
  })
  vi.mocked(previewLabel).mockReset()
})

async function pesar() {
  const user = userEvent.setup()
  render(<SaleFormModal onClose={vi.fn()} />)
  await user.type(screen.getByLabelText('Agregar producto (nombre o código)'), 'jam')
  await user.click(await screen.findByRole('button', { name: /Jamón cocido/ }))
  await user.selectOptions(screen.getByLabelText('Forma de pago'), 'debito')
  await user.type(screen.getByLabelText('Peso (g)'), '200')
  return user
}

describe('venta: fallo al obtener el precio de un peso', () => {
  it('error: se informa en la línea, no se repite solo, "Registrar venta" deshabilitado y "Reintentar" funciona', async () => {
    vi.mocked(previewLabel).mockRejectedValueOnce(new Error('x')).mockResolvedValue({ precio: 1600 } as Respuesta)
    const user = await pesar()
    expect(await screen.findByRole('alert', undefined, espera)).toHaveTextContent('No se pudo calcular el precio.')
    expect(screen.getByText('Falta el precio de un producto.')).toBeInTheDocument()
    expect(registrar()).toBeDisabled()
    await act(() => new Promise((r) => setTimeout(r, 600)))
    expect(previewLabel).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Reintentar precio de Jamón cocido' }))
    await waitFor(() => expect(registrar()).toBeEnabled(), espera)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('Falta el precio de un producto.')).not.toBeInTheDocument()
  })

  it('producto sin precio: lo dice, sin "Reintentar" y sin repetir el pedido', async () => {
    vi.mocked(previewLabel).mockResolvedValue({ precio: null } as unknown as Respuesta)
    await pesar()
    expect(await screen.findByRole('alert', undefined, espera)).toHaveTextContent('Este producto no tiene precio cargado.')
    expect(screen.queryByRole('button', { name: /Reintentar/ })).not.toBeInTheDocument()
    expect(registrar()).toBeDisabled()
    await act(() => new Promise((r) => setTimeout(r, 600)))
    expect(previewLabel).toHaveBeenCalledTimes(1)
  })
})
