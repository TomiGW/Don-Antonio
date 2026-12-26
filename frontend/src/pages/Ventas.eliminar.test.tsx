import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api/sales', async (orig) => ({ ...(await orig<typeof import('../api/sales')>()), listSales: vi.fn(), deleteSale: vi.fn() }))

import { deleteSale, listSales, type Venta, type VentaItem } from '../api/sales'
import Ventas from './Ventas'

const item = (tipo: VentaItem['tipo'], cantidad: number): VentaItem =>
  ({ codigo: tipo, nombre: tipo, tipo, cantidad, precio_unitario: 100, subtotal: 100 })

async function abrirConfirmacion(items: VentaItem[]) {
  const venta: Venta = { id: 'V-000001', fecha: '2026-12-01T12:00:00Z', productos: {}, precios: {}, items, total: 100, forma_pago: 'debito', pago_cliente: null, vuelto: null }
  vi.mocked(listSales).mockResolvedValue({ items: [venta], total: 1 })
  const user = userEvent.setup()
  render(<Ventas />)
  await user.click(await screen.findByRole('button', { name: 'Eliminar' }))
  return user
}

beforeEach(() => vi.mocked(deleteSale).mockReset().mockResolvedValue({ id: 'V-000001', unidades_devueltas: 0 }))

describe('eliminar una venta', () => {
  it('con unitarios permite eliminar sin devolver y lo avisa', async () => {
    const user = await abrirConfirmacion([item('unitario', 3), item('pesable', 200)])
    expect(screen.getByText(/Tiene 3 unidades/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Eliminar sin devolver' }))
    expect(deleteSale).toHaveBeenCalledExactlyOnceWith('V-000001', false)
    expect(await screen.findByRole('status')).toHaveTextContent('No se devolvieron unidades al stock.')
  })

  it('solo de pesables queda con la confirmación simple', async () => {
    const user = await abrirConfirmacion([item('pesable', 200)])
    expect(screen.queryByRole('button', { name: 'Eliminar sin devolver' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sí, eliminar venta' }))
    expect(deleteSale).toHaveBeenCalledExactlyOnceWith('V-000001', true)
  })
})
