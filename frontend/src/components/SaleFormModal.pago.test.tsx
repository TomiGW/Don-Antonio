import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { producto } from '../test/fixtures'
import { formatMoney } from '../utils/format'

vi.mock('../api/products', async (orig) => ({
  ...(await orig<typeof import('../api/products')>()),
  suggestProducts: vi.fn(),
  notifyProductsChanged: vi.fn(),
}))
vi.mock('../api/sales', async (orig) => ({
  ...(await orig<typeof import('../api/sales')>()),
  createSale: vi.fn(),
  notifySalesChanged: vi.fn(),
}))

import { suggestProducts } from '../api/products'
import { createSale } from '../api/sales'
import SaleFormModal from './SaleFormModal'

const plano = (s: string) => s.replace(/\s+/g, ' ').trim()
const vuelto = () => screen.queryByText(/Vuelto a entregar/)
const registrar = () => screen.getByRole('button', { name: 'Registrar venta' })

beforeEach(() => {
  vi.mocked(suggestProducts).mockReset().mockResolvedValue({ items: [producto({ precio: 1500 })] })
  vi.mocked(createSale).mockReset().mockResolvedValue(undefined as never)
})

/** Carrito con una unidad de $1500, forma de pago efectivo. */
async function venta(pago: string) {
  const user = userEvent.setup()
  render(<SaleFormModal onClose={vi.fn()} />)
  await user.type(screen.getByLabelText('Agregar producto (nombre o código)'), 'que')
  await user.click(await screen.findByRole('button', { name: /Queso cremoso/ }))
  if (pago) await user.type(screen.getByLabelText('Paga con', { selector: 'input' }), pago)
  return user
}

describe('venta en efectivo: "Paga con" y vuelto', () => {
  it.each([
    ['2000', 500], ['1500', 0], ['1500,50', 0.5], ['1500.5', 0.5], [' 2000 ', 500], ['2000000000', 1999998500],
  ])('"%s": calcula el vuelto y permite registrar', async (pago, esperado) => {
    await venta(pago)
    expect(plano(vuelto()!.textContent!)).toBe(plano(`Vuelto a entregar: ${formatMoney(esperado)}`))
    expect(registrar()).toBeEnabled()
  })

  it.each(['', 'abc', '1.500,00', '2000,123', '-2000', '1e4', '0x800'])('"%s": sin vuelto y no permite registrar', async (pago) => {
    await venta(pago)
    expect(vuelto()).not.toBeInTheDocument()
    expect(screen.queryByText('El pago es menor al total.')).not.toBeInTheDocument()
    expect(registrar()).toBeDisabled()
  })

  it('pago menor al total: avisa y no permite registrar', async () => {
    await venta('1499,99')
    expect(screen.getByText('El pago es menor al total.')).toBeInTheDocument()
    expect(registrar()).toBeDisabled()
  })

  it('envía el texto del pago recortado', async () => {
    const user = await venta(' 2000,50 ')
    await user.click(registrar())
    expect(createSale).toHaveBeenCalledWith({ items: [{ codigo: '1001', cantidad: 1 }], forma_pago: 'efectivo', pago_cliente: '2000,50' })
  })
})
