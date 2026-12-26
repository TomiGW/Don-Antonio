import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SUGERIDOS } from '../test/fixtures'

vi.mock('../api/products', async (orig) => ({
  ...(await orig<typeof import('../api/products')>()),
  suggestProducts: vi.fn(),
  loadProduct: vi.fn(),
  notifyProductsChanged: vi.fn(),
}))
vi.mock('../api/categories', () => ({
  listCategories: vi.fn().mockResolvedValue({ items: [{ id: 1, nombre: 'Lacteos', tramos: false }] }),
  createCategory: vi.fn(),
}))
vi.mock('../api/labels', async (orig) => ({
  ...(await orig<typeof import('../api/labels')>()),
  previewLabel: vi.fn().mockResolvedValue({ codigo: '1001', nombre: 'Queso cremoso', tipo: 'unitario', peso_g: null, precio: 1500, precio_kg: null, svg: null }),
  printLabel: vi.fn(),
}))
vi.mock('../api/sales', async (orig) => ({ ...(await orig<typeof import('../api/sales')>()), createSale: vi.fn() }))

import { suggestProducts } from '../api/products'
import LabelModal from './LabelModal'
import ProductFormModal from './ProductFormModal'
import SaleFormModal from './SaleFormModal'

const casos = [
  { nombre: 'ProductFormModal', rol: 'option', ui: (onClose: () => void) => <ProductFormModal onClose={onClose} />, campo: /nombre del producto/i },
  { nombre: 'SaleFormModal', rol: 'button', ui: (onClose: () => void) => <SaleFormModal onClose={onClose} />, campo: /agregar producto/i },
  { nombre: 'LabelModal', rol: 'button', ui: (onClose: () => void) => <LabelModal onClose={onClose} />, campo: /nombre del producto/i },
]

beforeEach(() => {
  vi.mocked(suggestProducts).mockReset().mockResolvedValue({ items: SUGERIDOS })
})

describe.each(casos)('Sugerencias en $nombre', ({ nombre, rol, ui, campo }) => {
  async function abrirConSugerencias() {
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(ui(onClose))
    const input = screen.getByLabelText(campo)
    await user.click(input)
    await user.type(input, 'que')
    const lista = await screen.findByRole('listbox')
    return { user, input, lista, onClose }
  }

  it('muestra las sugerencias al escribir', async () => {
    const { lista } = await abrirConSugerencias()
    expect(lista).toBeVisible()
    expect(screen.getAllByRole(rol, { name: /queso/i }).length).toBeGreaterThanOrEqual(3)
  })

  it('Escape cierra solo la lista; un segundo Escape cierra el modal', async () => {
    const { user, onClose } = await abrirConSugerencias()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    await user.keyboard('{Escape}')
    // El alta de producto tiene datos escritos: pregunta antes de cerrar (ver ProductFormModal.cierre.test.tsx).
    if (nombre === 'ProductFormModal') await user.click(screen.getByRole('button', { name: 'Cerrar sin guardar' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  // En la carga de producto, Tab salta directo a "Marca" (ver ProductFormModal.nombre.test.tsx).
  it.skipIf(nombre === 'ProductFormModal')('Tab desde el campo pasa por las sugerencias y al salir de la lista se cierra', async () => {
    const { user } = await abrirConSugerencias()
    await user.tab()
    expect(screen.getByRole('listbox')).toBeVisible() // el foco entra a la primera sugerencia
    expect(screen.getAllByRole('button', { name: /queso/i })[0]).toHaveFocus()
    await user.tab(); await user.tab(); await user.tab() // 3 sugerencias, la 4ª tecla sale
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('se cierra al salir del campo hacia atrás (Shift+Tab)', async () => {
    const { user } = await abrirConSugerencias()
    await user.tab({ shift: true })
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('se cierra al hacer clic afuera', async () => {
    const { user } = await abrirConSugerencias()
    await user.click(screen.getByRole('heading', { level: 2 }))
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('se reabre al volver a escribir', async () => {
    const { user, input } = await abrirConSugerencias()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    await user.type(input, 's')
    expect(await screen.findByRole('listbox')).toBeVisible()
  })

  it('se reabre al volver a enfocar el campo', async () => {
    const { user, input } = await abrirConSugerencias()
    await user.tab({ shift: true })
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    await user.click(input)
    expect(await screen.findByRole('listbox')).toBeVisible()
  })

  it('no se reabre sobre el campo siguiente si se salió con Tab antes de que lleguen los resultados', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(ui(onClose))
    const input = screen.getByLabelText(campo)
    await user.click(input)
    await user.type(input, 'que')
    await user.tab() // antes de los 250 ms de espera
    await waitFor(() => expect(suggestProducts).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 100)) // deja resolver la promesa
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('listbox', { hidden: true })).toHaveAttribute('hidden')
  })

  it('un clic en el borde de la lista (fuera de un botón) no la cierra', async () => {
    const { lista } = await abrirConSugerencias()
    fireEvent.mouseDown(lista)
    expect(screen.getByRole('listbox')).toBeVisible()
  })

  it('elegir una sugerencia con clic cierra la lista', async () => {
    const { user } = await abrirConSugerencias()
    await user.click(screen.getByRole(rol, { name: /Queso crema ·/i }))
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument())
  })
})
