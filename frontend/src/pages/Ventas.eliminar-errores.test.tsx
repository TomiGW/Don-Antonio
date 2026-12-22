import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'

vi.mock('../api/sales', async (orig) => ({ ...(await orig<typeof import('../api/sales')>()), listSales: vi.fn(), deleteSale: vi.fn() }))
vi.mock('../api/products', async (orig) => ({ ...(await orig<typeof import('../api/products')>()), listProducts: vi.fn(), notifyProductsChanged: vi.fn() }))

import { deleteSale, listSales, type Venta } from '../api/sales'
import { listProducts, notifyProductsChanged } from '../api/products'
import { producto } from '../test/fixtures'
import Productos from './Productos'
import Ventas from './Ventas'

const venta: Venta = {
  id: 'V-000001', fecha: '2026-12-01T12:00:00Z', productos: {}, precios: {}, total: 100, forma_pago: 'debito', pago_cliente: null, vuelto: null,
  items: [{ codigo: 'P-000001', nombre: 'Queso', tipo: 'unitario', cantidad: 1, precio_unitario: 100, subtotal: 100 }],
}

beforeEach(() => {
  vi.mocked(listSales).mockReset().mockResolvedValue({ items: [venta], total: 1 })
  vi.mocked(deleteSale).mockReset()
  vi.mocked(notifyProductsChanged).mockReset()
})

async function abrir() {
  const user = userEvent.setup()
  render(<Ventas />)
  await user.click(await screen.findByRole('button', { name: 'Eliminar' }))
  return user
}

describe('cartel de eliminar venta', () => {
  it('cancelar no borra', async () => {
    const user = await abrir()
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(deleteSale).not.toHaveBeenCalled()
  })

  it('mientras borra, las dos opciones quedan deshabilitadas', async () => {
    let responder!: (r: Awaited<ReturnType<typeof deleteSale>>) => void
    vi.mocked(deleteSale).mockReturnValue(new Promise((r) => { responder = r }))
    const user = await abrir()
    await user.click(screen.getByRole('button', { name: 'Eliminar y devolver al stock' }))
    expect(screen.getByRole('button', { name: 'Eliminando…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Eliminar sin devolver' })).toBeDisabled()
    await act(async () => { responder({ id: 'V-000001', unidades_devueltas: 1 }) })
    expect(screen.getByRole('status')).toHaveTextContent('Se devolvieron al stock: 1 unidad.')
    expect(deleteSale).toHaveBeenCalledExactlyOnceWith('V-000001', true)
  })

  it('si el borrado falla, cierra el cartel, muestra el error y no avisa cambios', async () => {
    vi.mocked(deleteSale).mockRejectedValue(new ApiError(404, 'NOT_FOUND', "La venta 'V-000001' no existe."))
    const user = await abrir()
    await user.click(screen.getByRole('button', { name: 'Eliminar sin devolver' }))
    expect(await screen.findByText("La venta 'V-000001' no existe.")).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(notifyProductsChanged).not.toHaveBeenCalled()
  })
})

describe('URL del borrado', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('solo agrega devolver_stock=false cuando no se devuelve', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response('{}', { headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)
    const real = await vi.importActual<typeof import('../api/sales')>('../api/sales')
    await real.deleteSale('V-000001')
    await real.deleteSale('V-000001', false)
    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual([
      '/api/v1/sales/V-000001', '/api/v1/sales/V-000001?devolver_stock=false',
    ])
  })
})

describe('tarjetas de producto', () => {
  it.each(['unitario', 'pesable'] as const)('%s: solo tiene los botones ícono Editar y Eliminar, sin "Reducir stock"', async (tipo) => {
    vi.mocked(listProducts).mockResolvedValue({ items: [producto({ tipo })], total: 1 })
    render(<Productos />)
    const editar = await screen.findByRole('button', { name: 'Editar' })
    expect(editar).toHaveAttribute('title', 'Editar')
    expect(editar.querySelector('svg')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Eliminar' })).toHaveAttribute('title', 'Eliminar')
    expect(screen.queryByRole('button', { name: /reducir/i })).not.toBeInTheDocument()
  })
})
