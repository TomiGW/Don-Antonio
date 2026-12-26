import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { producto } from '../test/fixtures'

vi.mock('../api/products', async (orig) => ({
  ...(await orig<typeof import('../api/products')>()),
  suggestProducts: vi.fn().mockResolvedValue({ items: [] }),
  loadProduct: vi.fn(),
  notifyProductsChanged: vi.fn(),
}))
vi.mock('../api/categories', () => ({ listCategories: vi.fn().mockResolvedValue({ items: [] }), createCategory: vi.fn() }))
vi.mock('../api/labels', async (orig) => ({ ...(await orig<typeof import('../api/labels')>()), previewLabel: vi.fn(), printLabel: vi.fn() }))
vi.mock('../api/sales', async (orig) => ({ ...(await orig<typeof import('../api/sales')>()), createSale: vi.fn() }))

import { loadProduct } from '../api/products'
import LabelModal from './LabelModal'
import ProductFormModal from './ProductFormModal'
import SaleFormModal from './SaleFormModal'

beforeEach(() => { vi.mocked(loadProduct).mockReset() })

describe('Pie fijo (.modal-pie) de los modales', () => {
  it('ProductFormModal: botones y mensaje de error dentro del pie', async () => {
    vi.mocked(loadProduct).mockRejectedValue(new ApiError(400, 'ERROR', 'Datos inválidos de ejemplo'))
    const user = userEvent.setup()
    render(<ProductFormModal onClose={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Guardar producto' }))
    const alerta = await screen.findByRole('alert')
    const pie = alerta.closest('.modal-pie') as HTMLElement
    expect(pie).not.toBeNull()
    expect(pie).toContainElement(screen.getByRole('button', { name: 'Guardar producto' }))
    expect(within(pie).getByRole('button', { name: 'Cerrar' })).toBeInTheDocument()
  })

  it('ProductFormModal: el mensaje de éxito queda dentro del pie', async () => {
    vi.mocked(loadProduct).mockResolvedValue({ codigo: '1001', accion: 'created', stock: 5 })
    const user = userEvent.setup()
    render(<ProductFormModal onClose={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Guardar producto' }))
    // Hay varias regiones `status` (algunas vacías): se busca por el texto.
    const ok = await screen.findByText(/producto cargado correctamente/i)
    expect(ok.closest('.modal-pie')).not.toBeNull()
    expect(ok).toHaveAttribute('role', 'status')
  })

  it('ProductFormModal en edición: el pie contiene "Guardar cambios"', () => {
    render(<ProductFormModal producto={producto()} onClose={() => {}} />)
    expect(screen.getByRole('button', { name: 'Guardar cambios' }).closest('.modal-pie')).not.toBeNull()
  })

  it('SaleFormModal: botones dentro del pie', () => {
    render(<SaleFormModal onClose={() => {}} />)
    expect(screen.getByRole('button', { name: 'Registrar venta' }).closest('.modal-pie')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Cancelar' }).closest('.modal-pie')).not.toBeNull()
  })

  it('LabelModal: botones dentro del pie y error de campo al enviar vacío', async () => {
    const user = userEvent.setup()
    render(<LabelModal onClose={() => {}} />)
    const imprimir = screen.getByRole('button', { name: 'Imprimir etiqueta' })
    expect(imprimir.closest('.modal-pie')).not.toBeNull()
    expect(within(imprimir.closest('.modal-pie') as HTMLElement).getByRole('button', { name: 'Cerrar' })).toBeInTheDocument()
    await user.click(imprimir)
    expect(await screen.findByText(/falta cargar el siguiente dato/i)).toBeInTheDocument()
  })
})
