import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { producto } from '../test/fixtures'

vi.mock('../api/products', async (orig) => ({
  ...(await orig<typeof import('../api/products')>()),
  suggestProducts: vi.fn().mockResolvedValue({ items: [] }),
  listProducts: vi.fn(),
  loadProduct: vi.fn(),
  editProduct: vi.fn(),
  adjustStock: vi.fn(),
  notifyProductsChanged: vi.fn(),
}))
vi.mock('../api/categories', () => ({
  listCategories: vi.fn().mockResolvedValue({ items: [{ id: 1, nombre: 'Lacteos', tramos: false }] }),
  createCategory: vi.fn(),
}))
vi.mock('../api/sales', async (orig) => ({ ...(await orig<typeof import('../api/sales')>()), listSales: vi.fn(), createSale: vi.fn() }))
vi.mock('../api/labels', async (orig) => ({ ...(await orig<typeof import('../api/labels')>()), previewLabel: vi.fn(), printLabel: vi.fn() }))

import { createCategory } from '../api/categories'
import { editProduct, listProducts, loadProduct, suggestProducts } from '../api/products'
import { listSales } from '../api/sales'
import Productos from '../pages/Productos'
import Ventas from '../pages/Ventas'
import AddMenu from './AddMenu'
import LabelModal from './LabelModal'
import ProductFormModal from './ProductFormModal'
import SaleFormModal from './SaleFormModal'

beforeEach(() => {
  vi.mocked(suggestProducts).mockReset().mockResolvedValue({ items: [] })
  vi.mocked(listProducts).mockReset().mockResolvedValue({ items: [producto()], total: 1 })
  vi.mocked(loadProduct).mockReset().mockResolvedValue({ codigo: '2000', accion: 'created', stock: 1 })
  vi.mocked(editProduct).mockReset().mockResolvedValue({ codigo: '1001' })
  vi.mocked(listSales).mockReset().mockResolvedValue({
    items: [{
      id: 'V-000001', fecha: '2026-12-01T12:00:00Z', productos: {}, precios: {}, total: 100, forma_pago: 'debito', pago_cliente: null, vuelto: null,
      items: [{ codigo: '1001', nombre: 'Queso cremoso', tipo: 'unitario', cantidad: 1, precio_unitario: 100, subtotal: 100 }],
    }],
    total: 1,
  })
})

const dialogo = () => screen.getByRole('dialog')
const nombre = () => screen.getByLabelText<HTMLInputElement>('Nombre del producto')
const categoria = () => screen.getByLabelText<HTMLSelectElement>('Categoría')
const boton = (name: string) => screen.getByRole('button', { name })
const equis = () => dialogo().querySelector<HTMLButtonElement>('.icon-btn')!
const errorDe = (...campos: string[]) => new ApiError(400, 'VALIDATION', 'Revisá los datos.',
  campos.map((field) => ({ field, code: 'INVALID', message: `Error en ${field}.` })))

describe('foco inicial', () => {
  it.each([['sin StrictMode', false], ['con StrictMode', true]])('alta: arranca en "Nombre del producto" (%s)', (_caso, estricto) => {
    const form = <ProductFormModal onClose={() => {}} />
    render(estricto ? <StrictMode>{form}</StrictMode> : form)
    expect(nombre()).toHaveFocus()
  })

  it.each([
    ['edición', () => <ProductFormModal producto={producto()} onClose={() => {}} />],
    ['etiqueta', () => <LabelModal onClose={() => {}} />],
  ])('%s: queda en el pop up, no en un botón ni en un campo', (_caso, ui) => {
    render(<StrictMode>{ui()}</StrictMode>)
    expect(dialogo()).toHaveFocus()
  })
})

describe('foco inicial en venta', () => {
  it('arranca en el buscador de productos (autoFocus del formulario)', () => {
    render(<StrictMode><SaleFormModal onClose={() => {}} /></StrictMode>)
    expect(screen.getByLabelText('Agregar producto (nombre o código)')).toHaveFocus()
  })
})

describe('foco al primer error', () => {
  it('alta: va al primer campo con error en el orden del formulario y lo describe', async () => {
    vi.mocked(loadProduct).mockRejectedValue(errorDe('cantidad', 'marca'))
    const user = userEvent.setup()
    render(<ProductFormModal onClose={() => {}} />)
    await user.click(boton('Guardar producto'))
    const marca = screen.getByLabelText('Marca')
    await waitFor(() => expect(marca).toHaveFocus())
    expect(marca).toHaveAccessibleDescription('Error en marca.')
  })

  it('un error general no mueve el foco a ningún campo', async () => {
    vi.mocked(loadProduct).mockRejectedValue(new ApiError(500, 'ERROR', 'No se pudo guardar.'))
    const user = userEvent.setup()
    render(<ProductFormModal onClose={() => {}} />)
    await user.click(boton('Guardar producto'))
    await screen.findByRole('alert')
    expect(boton('Guardar producto')).toHaveFocus()
  })

  it('edición: un stock inválido recibe el foco', async () => {
    const user = userEvent.setup()
    render(<ProductFormModal producto={producto()} onClose={() => {}} />)
    await user.click(boton('Desbloquear stock'))
    const stock = screen.getByLabelText('Stock disponible', { selector: 'input' })
    await waitFor(() => expect(stock).not.toHaveAttribute('readonly'))
    await user.clear(stock)
    await user.type(stock, 'abc')
    await user.click(boton('Guardar cambios'))
    expect(stock).toHaveFocus()
    expect(editProduct).not.toHaveBeenCalled()
  })
})

describe('foco después de una acción', () => {
  it('tras una carga exitosa vuelve a "Nombre del producto"', async () => {
    const user = userEvent.setup()
    render(<ProductFormModal onClose={() => {}} />)
    await user.type(nombre(), 'Queso')
    await user.click(boton('Guardar producto'))
    await screen.findByText(/Producto cargado correctamente/)
    expect(nombre()).toHaveFocus()
    expect(nombre()).toHaveValue('')
  })

  it('al cancelar "Nueva categoría" va al select de categoría', async () => {
    const user = userEvent.setup()
    render(<ProductFormModal onClose={() => {}} />)
    await user.click(boton('+ Nueva categoría'))
    await user.click(boton('Cancelar'))
    expect(categoria()).toHaveFocus()
  })

  it('al crear una categoría va al select de categoría', async () => {
    vi.mocked(createCategory).mockResolvedValue({ id: 9, nombre: 'Bebidas', tramos: false })
    const user = userEvent.setup()
    render(<ProductFormModal onClose={() => {}} />)
    await user.click(boton('+ Nueva categoría'))
    await user.type(screen.getByLabelText('Nombre de la nueva categoría'), 'Bebidas{Enter}')
    await waitFor(() => expect(categoria()).toHaveFocus())
    expect(categoria()).toHaveValue('Bebidas')
  })

  it('"Cargar como nuevo" limpia el formulario y enfoca "Nombre del producto"', async () => {
    vi.mocked(suggestProducts).mockResolvedValue({ items: [producto()] })
    const user = userEvent.setup()
    render(<ProductFormModal onClose={() => {}} />)
    await user.type(nombre(), 'que')
    await user.click(await screen.findByRole('option', { name: /Queso cremoso/ }))
    await user.click(boton('Cargar como nuevo'))
    expect(nombre()).toHaveFocus()
    expect(nombre()).toHaveValue('')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })
})

/*
 * Con la demora por defecto, user-event espera un `setTimeout(0)` en cada acción (~15 ms en Windows): las más de 40
 * pulsaciones de `esperarCiclo` sumaban segundos y el caso rozaba el límite de 5 s. Los eventos disparados son los mismos.
 */
const sinDemora = () => userEvent.setup({ delay: null })

/** Desde el final, Tab vuelve a la ×; desde la ×, Shift+Tab va al final; en muchas pulsaciones no sale nunca. */
async function esperarCiclo(user: ReturnType<typeof userEvent.setup>, ultimo: HTMLElement) {
  ultimo.focus()
  await user.tab()
  expect(equis()).toHaveFocus()
  await user.tab({ shift: true })
  expect(ultimo).toHaveFocus()
  dialogo().focus()
  await user.tab({ shift: true })
  expect(ultimo).toHaveFocus()
  for (const shift of [false, true]) {
    for (let i = 0; i < 20; i++) {
      await user.tab({ shift })
      expect(dialogo()).toContainElement(document.activeElement as HTMLElement)
    }
  }
}

describe('Tab no sale del pop up y al cerrar vuelve a quien lo abrió', () => {
  it.each([
    ['producto', 'Añadir un nuevo producto', 'Guardar producto'],
    ['etiqueta', 'Generar una nueva etiqueta', null],
  ])('desde el botón "+" (%s)', async (_caso, opcion, ultimo) => {
    const user = sinDemora()
    render(<><button type="button">fondo</button><AddMenu /></>)
    await user.click(boton('Añadir productos'))
    await user.click(screen.getByRole('menuitem', { name: opcion }))
    if (ultimo) await esperarCiclo(user, boton(ultimo))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(boton('Añadir productos')).toHaveFocus()
  })

  it('venta: con el botón principal deshabilitado, el ciclo lo saltea', async () => {
    const user = sinDemora()
    render(<Ventas />)
    const abrir = await screen.findByRole('button', { name: 'Nueva venta' })
    await user.click(abrir)
    expect(boton('Registrar venta')).toBeDisabled()
    await esperarCiclo(user, boton('Cancelar'))
    await user.click(boton('Cancelar'))
    expect(abrir).toHaveFocus()
  })

  it.each([
    ['borrado de producto', Productos],
    ['borrado de venta', Ventas],
  ])('%s: arranca sin botón enfocado, cicla y devuelve el foco', async (_caso, Pagina) => {
    const user = sinDemora()
    render(<Pagina />)
    const abrir = await screen.findByRole('button', { name: 'Eliminar' })
    await user.click(abrir)
    expect(dialogo()).toHaveFocus()
    const botones = [...dialogo().querySelectorAll('button')]
    await esperarCiclo(user, botones[botones.length - 1])
    await user.click(boton('Cancelar'))
    expect(abrir).toHaveFocus()
  })

  it('edición: al cerrar con la × vuelve a "Editar"', async () => {
    const user = sinDemora()
    render(<Productos />)
    const editar = await screen.findByRole('button', { name: 'Editar' })
    await user.click(editar)
    await esperarCiclo(user, boton('Guardar cambios'))
    await user.click(equis())
    expect(editar).toHaveFocus()
  })
})
