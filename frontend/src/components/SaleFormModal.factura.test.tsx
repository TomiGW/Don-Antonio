import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { producto } from '../test/fixtures'
import { SVG_DEMO, ventaDemo } from '../test/ventas'
import { formatMoney } from '../utils/format'

vi.mock('../api/products', async (orig) => ({
  ...(await orig<typeof import('../api/products')>()),
  suggestProducts: vi.fn(),
}))
vi.mock('../api/sales', async (orig) => ({
  ...(await orig<typeof import('../api/sales')>()),
  listSales: vi.fn(), createSale: vi.fn(), previewReceipt: vi.fn(), printReceipt: vi.fn(),
}))

import { suggestProducts } from '../api/products'
import { createSale, listSales, previewReceipt, printReceipt } from '../api/sales'
import Ventas from '../pages/Ventas'
import LabelModal from './LabelModal'

const boton = (name: string) => screen.getByRole('button', { name })

beforeEach(() => {
  vi.mocked(suggestProducts).mockReset().mockResolvedValue({ items: [producto({ precio: 1500 })] })
  vi.mocked(listSales).mockReset().mockResolvedValue({ items: [], total: 0 })
  vi.mocked(createSale).mockReset().mockResolvedValue(ventaDemo())
  vi.mocked(previewReceipt).mockReset().mockResolvedValue({ svg: SVG_DEMO })
  vi.mocked(printReceipt).mockReset().mockResolvedValue({ id: 'V-000123', impreso: true })
})

/** Registra una venta en efectivo desde la pantalla Ventas. */
async function registrar() {
  const user = userEvent.setup()
  render(<Ventas />)
  await user.click(boton('Nueva venta'))
  await user.type(screen.getByLabelText('Agregar producto (nombre o código)'), 'que')
  await user.click(await screen.findByRole('button', { name: /Queso cremoso/ }))
  await user.type(screen.getByLabelText('Paga con', { selector: 'input' }), '2000')
  await user.click(boton('Registrar venta'))
  return user
}

describe('factura al registrar una venta', () => {
  it('aparece tras registrar, con id, total y vuelto, sin imprimir solo', async () => {
    await registrar()
    const dialogo = await screen.findByRole('dialog', { name: 'Venta registrada' })
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    const plano = dialogo.textContent!.replace(/\s+/g, ' ')
    for (const t of ['V-000123', `Total ${formatMoney(1500)}`, `Vuelto ${formatMoney(500)}`]) expect(plano).toContain(t.replace(/\s+/g, ' '))
    expect(await within(dialogo).findByRole('img', { name: /Vista previa/ })).toBeInTheDocument()
    expect(within(dialogo).getByText(/colocá el rollo de factura/i)).toBeInTheDocument()
    expect(printReceipt).not.toHaveBeenCalled()
    expect(dialogo).toHaveFocus()
  })

  it('sin efectivo no muestra vuelto', async () => {
    vi.mocked(createSale).mockResolvedValue(ventaDemo({ forma_pago: 'debito', pago_cliente: null, vuelto: null }))
    await registrar()
    expect(await screen.findByRole('dialog', { name: 'Venta registrada' })).not.toHaveTextContent('Vuelto')
  })

  it('"Ahora no" no imprime y el foco vuelve a "Nueva venta"', async () => {
    const user = await registrar()
    await user.click(await screen.findByRole('button', { name: 'Ahora no' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(printReceipt).not.toHaveBeenCalled()
    expect(boton('Nueva venta')).toHaveFocus()
  })

  it('502: avisa que la venta quedó registrada y reintenta sin registrarla de nuevo', async () => {
    vi.mocked(printReceipt).mockRejectedValueOnce(new ApiError(502, 'PRINTER_ERROR', 'x'))
    const user = await registrar()
    await screen.findByRole('img', { name: /Vista previa/ })
    await user.click(boton('Imprimir factura'))
    expect(await screen.findByRole('alert')).toHaveTextContent('La venta quedó registrada')
    expect(boton('Ahora no')).toHaveFocus()
    await user.click(boton('Reintentar'))
    expect(await screen.findByRole('status')).toHaveTextContent('Factura enviada')
    await user.click(boton('Listo'))
    expect(createSale).toHaveBeenCalledOnce()
    expect(printReceipt).toHaveBeenCalledTimes(2)
    expect(boton('Nueva venta')).toHaveFocus()
  })

  it('si el alta falla no aparece la factura', async () => {
    vi.mocked(createSale).mockRejectedValue(new ApiError(500, 'ERROR', 'Falló el alta'))
    await registrar()
    expect(await screen.findByRole('alert')).toHaveTextContent('Falló el alta')
    expect(screen.queryByRole('dialog', { name: 'Venta registrada' })).not.toBeInTheDocument()
    expect(previewReceipt).not.toHaveBeenCalled()
  })
})

describe('etiquetas', () => {
  it('avisa que hay que poner el rollo de etiquetas', () => {
    render(<LabelModal onClose={vi.fn()} />)
    expect(screen.getByText(/colocá el rollo de etiquetas/i)).toBeInTheDocument()
  })
})
