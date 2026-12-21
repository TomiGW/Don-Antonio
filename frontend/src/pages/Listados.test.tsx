import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { producto } from '../test/fixtures'

vi.mock('../api/products', async (orig) => ({ ...(await orig<typeof import('../api/products')>()), listProducts: vi.fn() }))
vi.mock('../api/sales', async (orig) => ({ ...(await orig<typeof import('../api/sales')>()), listSales: vi.fn() }))

import { listProducts } from '../api/products'
import { listSales } from '../api/sales'
import Productos from './Productos'
import Ventas from './Ventas'

const caida = () => new ApiError(0, 'NETWORK', 'No se pudo conectar con el servidor.')

const casos = [
  {
    nombre: 'Productos', Page: Productos, mock: () => vi.mocked(listProducts),
    vacio: /todavía no hay productos/i, errorTexto: /no se pudo conectar/i,
    conDatos: { items: [producto({ nombre: 'Queso cremoso' })], total: 1 }, dato: 'Queso cremoso', sinDatos: { items: [], total: 0 },
  },
  {
    nombre: 'Ventas', Page: Ventas, mock: () => vi.mocked(listSales),
    vacio: /todavía no hay ventas/i, errorTexto: /no se pudo conectar/i,
    conDatos: {
      items: [{ id: 'V-1', fecha: '2026-12-13T14:30:00Z', productos: {}, precios: {}, items: [{ codigo: '1001', nombre: 'Yerba Taragui', tipo: 'unitario', cantidad: 1, precio_unitario: 3000, subtotal: 3000 }], total: 3000, forma_pago: 'efectivo', pago_cliente: null, vuelto: null }],
      total: 1,
    },
    dato: 'Yerba Taragui', sinDatos: { items: [], total: 0 },
  },
] as const

describe.each(casos)('Estados de carga de $nombre', ({ Page, mock, vacio, errorTexto, conDatos, dato, sinDatos }) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const api = () => mock() as any
  beforeEach(() => { api().mockReset() })

  it('con la API caída muestra el error y "Reintentar", sin el mensaje de lista vacía', async () => {
    api().mockRejectedValue(caida())
    render(<Page />)
    expect(await screen.findByRole('alert')).toHaveTextContent(errorTexto)
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    expect(screen.queryByText(vacio)).not.toBeInTheDocument()
  })

  it('durante el reintento se ve "Cargando…" y no el botón', async () => {
    let resolver!: (v: unknown) => void
    api().mockRejectedValueOnce(caida()).mockReturnValueOnce(new Promise((r) => { resolver = r }))
    render(<Page />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Reintentar' }))
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
    resolver(conDatos)
    expect(await screen.findByText(dato)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText(vacio)).not.toBeInTheDocument()
  })

  it('sin error y sin datos muestra el mensaje de lista vacía', async () => {
    api().mockResolvedValue(sinDatos)
    render(<Page />)
    expect(await screen.findByText(vacio)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Cargando…')).not.toBeInTheDocument())
  })
})
