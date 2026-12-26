import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { producto } from '../test/fixtures'

vi.mock('../api/products', async (orig) => ({
  ...(await orig<typeof import('../api/products')>()),
  suggestProducts: vi.fn(),
  listProducts: vi.fn(),
  loadProduct: vi.fn(),
  editProduct: vi.fn(),
  adjustStock: vi.fn(),
  notifyProductsChanged: vi.fn(),
}))
vi.mock('../api/categories', () => ({
  listCategories: vi.fn().mockResolvedValue({
    items: [{ id: 1, nombre: 'Lacteos', tramos: false }, { id: 2, nombre: 'Fiambres', tramos: true }],
  }),
  createCategory: vi.fn(),
}))

import { adjustStock, editProduct, listProducts, loadProduct, suggestProducts, type Producto } from '../api/products'
import AddMenu from './AddMenu'
import ProductFormModal from './ProductFormModal'

const TITULO = '¿Cerrar sin guardar?'

beforeEach(() => {
  vi.mocked(suggestProducts).mockReset().mockResolvedValue({ items: [] })
  vi.mocked(listProducts).mockReset().mockResolvedValue({ items: [producto()], total: 1 })
  vi.mocked(loadProduct).mockReset().mockResolvedValue({ codigo: '2000', accion: 'created', stock: 1 })
  vi.mocked(editProduct).mockReset().mockResolvedValue({ codigo: '1001' })
  vi.mocked(adjustStock).mockReset().mockResolvedValue({ codigo: '1001', stock: 3 })
})

type Usuario = ReturnType<typeof userEvent.setup>
type Modo = 'alta' | 'edición'

const formulario = () => screen.getByRole('dialog', { name: /producto/i })
const confirmacion = () => screen.queryByRole('dialog', { name: TITULO })
const nombre = () => screen.getByLabelText<HTMLInputElement>('Nombre del producto')
const marca = () => screen.getByLabelText<HTMLInputElement>('Marca')
const boton = (name: string) => screen.getByRole('button', { name })
const equis = () => formulario().querySelector<HTMLButtonElement>('.icon-btn')!
/** El botón del pie (la × también se llama "Cerrar"). */
const delPie = () => formulario().querySelector<HTMLButtonElement>('.modal-pie .btn.secundario')!

const VIAS: [string, (user: Usuario) => Promise<void>][] = [
  ['Escape', (user) => user.keyboard('{Escape}')],
  ['la ×', (user) => user.click(equis())],
  ['clic afuera', (user) => user.click(formulario().parentElement!)],
  ['el botón del pie', (user) => user.click(delPie())],
]

function abrir(modo: Modo = 'alta', over: Partial<Producto> = {}) {
  const onClose = vi.fn()
  const user = userEvent.setup()
  render(
    <StrictMode>
      <ProductFormModal producto={modo === 'edición' ? producto(over) : undefined} onClose={onClose} />
    </StrictMode>,
  )
  return { user, onClose }
}

/** Las categorías llegan asincrónicas. */
const categoriasCargadas = () => screen.findByRole('option', { name: 'Fiambres' })

describe.each<Modo>(['alta', 'edición'])('cierre del formulario (%s)', (modo) => {
  it.each(VIAS)('sin cambios, %s cierra directo', async (_via, cerrar) => {
    const { user, onClose } = abrir(modo)
    await cerrar(user)
    expect(onClose).toHaveBeenCalledOnce()
    expect(confirmacion()).not.toBeInTheDocument()
  })

  it.each(VIAS)('con cambios, %s pregunta antes de cerrar', async (_via, cerrar) => {
    const { user, onClose } = abrir(modo)
    await user.type(marca(), 'x')
    await cerrar(user)
    expect(confirmacion()).toBeInTheDocument()
    expect(confirmacion()).toHaveTextContent('Los datos que cargaste se van a perder.')
    expect(onClose).not.toHaveBeenCalled()
    expect(boton('Seguir editando')).toHaveFocus()
    await user.click(boton('Cerrar sin guardar'))
    expect(onClose).toHaveBeenCalledOnce()
  })
})

describe('confirmación: seguir editando', () => {
  const SALIDAS: [string, (user: Usuario) => Promise<void>][] = [
    ['el botón', (user) => user.click(boton('Seguir editando'))],
    ['Enter', (user) => user.keyboard('{Enter}')],
    ['Escape', (user) => user.keyboard('{Escape}')],
    ['la ×', (user) => user.click(confirmacion()!.querySelector('.icon-btn')!)],
    ['clic afuera', (user) => user.click(confirmacion()!.parentElement!)],
  ]

  it.each(SALIDAS)('con %s se cierra solo la confirmación, sin perder datos, y el foco vuelve al campo', async (_salida, salir) => {
    const { user, onClose } = abrir()
    await user.type(marca(), 'Marca Demo')
    await user.keyboard('{Escape}')
    await salir(user)
    expect(confirmacion()).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    expect(marca()).toHaveValue('Marca Demo')
    expect(marca()).toHaveFocus()
  })

  it('Escape repetido alterna: nunca cierra el formulario ni apila confirmaciones', async () => {
    const { user, onClose } = abrir()
    await user.type(marca(), 'x')
    for (let i = 0; i < 3; i++) {
      await user.keyboard('{Escape}')
      expect(screen.getAllByRole('dialog')).toHaveLength(2)
      await user.keyboard('{Escape}')
      expect(screen.getAllByRole('dialog')).toHaveLength(1)
    }
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Tab y Shift+Tab no salen de la confirmación', async () => {
    const { user } = abrir()
    await user.type(marca(), 'x')
    await user.keyboard('{Escape}')
    for (const shift of [false, true]) {
      for (let i = 0; i < 6; i++) {
        await user.tab({ shift })
        expect(confirmacion()).toContainElement(document.activeElement as HTMLElement)
      }
    }
  })

  it('con las sugerencias abiertas, el primer Escape cierra la lista y el segundo pregunta', async () => {
    vi.mocked(suggestProducts).mockResolvedValue({ items: [producto()] })
    const { user } = abrir()
    await user.type(nombre(), 'que')
    await screen.findByRole('listbox')
    await user.keyboard('{Escape}')
    expect(confirmacion()).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(confirmacion()).toBeInTheDocument()
  })
})

describe('qué cuenta como cambio', () => {
  async function cerrarYVer(user: Usuario, onClose: () => void, pregunta: boolean) {
    await user.click(equis())
    expect(confirmacion() !== null).toBe(pregunta)
    expect(vi.mocked(onClose).mock.calls.length).toBe(pregunta ? 0 : 1)
  }

  it.each<[string, (user: Usuario) => Promise<void>, boolean]>([
    ['solo espacios', (user) => user.type(marca(), '   '), false],
    ['escribir y borrar', async (user) => { await user.type(marca(), 'ab'); await user.clear(marca()) }, false],
    ['elegir categoría', (user) => user.selectOptions(screen.getByLabelText('Categoría'), 'Lacteos'), true],
    ['cambiar el tipo', (user) => user.selectOptions(screen.getByLabelText('Tipo'), 'pesable'), true],
    ['tildar la oferta', (user) => user.click(screen.getByLabelText('Es una oferta')), true],
    ['abrir "Nueva categoría" sin escribir', (user) => user.click(boton('+ Nueva categoría')), false],
    ['escribir una categoría nueva', async (user) => {
      await user.click(boton('+ Nueva categoría'))
      await user.type(screen.getByLabelText('Nombre de la nueva categoría'), 'Bebidas')
    }, true],
  ])('%s', async (_caso, hacer, pregunta) => {
    const { user, onClose } = abrir()
    await categoriasCargadas()
    await hacer(user)
    await cerrarYVer(user, onClose, pregunta)
  })

  it.each<[string, string | null, boolean]>([
    ['desbloqueado sin cambiar', null, false],
    ['desbloqueado y cambiado', '4', true],
  ])('stock %s', async (_caso, valor, pregunta) => {
    const { user, onClose } = abrir('edición')
    await user.click(boton('Desbloquear stock'))
    const stock = screen.getByLabelText('Stock disponible', { selector: 'input' })
    await waitFor(() => expect(stock).not.toHaveAttribute('readonly'))
    if (valor) { await user.clear(stock); await user.type(stock, valor) }
    await cerrarYVer(user, onClose, pregunta)
  })

  it.each<[string, boolean]>([['sin tocar nada', false], ['con una cantidad cargada', true]])(
    'producto existente elegido, %s', async (_caso, pregunta) => {
      vi.mocked(suggestProducts).mockResolvedValue({ items: [producto()] })
      const { user, onClose } = abrir()
      await user.type(nombre(), 'que')
      await user.click(await screen.findByRole('option', { name: /Queso cremoso/ }))
      if (pregunta) await user.type(screen.getByLabelText('Cantidad ingresada'), '2')
      await cerrarYVer(user, onClose, pregunta)
    })

  it('"Cargar como nuevo" deja el formulario sin cambios pendientes', async () => {
    vi.mocked(suggestProducts).mockResolvedValue({ items: [producto()] })
    const { user, onClose } = abrir()
    await user.type(nombre(), 'que')
    await user.click(await screen.findByRole('option', { name: /Queso cremoso/ }))
    await user.click(boton('Cargar como nuevo'))
    await cerrarYVer(user, onClose, false)
  })

  it('después de una carga exitosa cierra sin preguntar', async () => {
    const { user, onClose } = abrir()
    await user.type(marca(), 'Marca Demo')
    await user.click(boton('Guardar producto'))
    await screen.findByText(/Producto cargado correctamente/)
    await cerrarYVer(user, onClose, false)
  })

  it('si la carga falla, lo escrito sigue contando como cambio', async () => {
    vi.mocked(loadProduct).mockRejectedValue(new ApiError(500, 'ERROR', 'No se pudo guardar.'))
    const { user, onClose } = abrir()
    await user.type(marca(), 'Marca Demo')
    await user.click(boton('Guardar producto'))
    await screen.findByRole('alert')
    await cerrarYVer(user, onClose, true)
  })

  it('edición: si el catálogo se guardó y falla el stock, pregunta solo por el stock pendiente', async () => {
    vi.mocked(adjustStock).mockRejectedValue(new ApiError(500, 'ERROR', 'No se pudo ajustar.'))
    const { user, onClose } = abrir('edición')
    await user.type(marca(), ' x')
    await user.click(boton('Desbloquear stock'))
    const stock = screen.getByLabelText('Stock disponible', { selector: 'input' })
    await waitFor(() => expect(stock).not.toHaveAttribute('readonly'))
    await user.clear(stock)
    await user.type(stock, '4')
    await user.click(boton('Guardar cambios'))
    await screen.findByRole('alert')
    await user.click(boton('Bloquear stock')) // descarta el stock: el catálogo ya está guardado
    await cerrarYVer(user, onClose, false)
  })
})

describe('mientras guarda no se puede cerrar', () => {
  function pendiente<T>(mock: { mockReturnValue: (p: Promise<T>) => unknown }) {
    let resolver!: (v: T) => void
    let rechazar!: (e: unknown) => void
    mock.mockReturnValue(new Promise<T>((ok, mal) => { resolver = ok; rechazar = mal }))
    return { resolver: (v: T) => act(async () => resolver(v)), rechazar: (e: unknown) => act(async () => rechazar(e)) }
  }

  it.each(VIAS)('alta: %s no cierra ni pregunta', async (_via, cerrar) => {
    pendiente(vi.mocked(loadProduct))
    const { user, onClose } = abrir()
    await user.type(marca(), 'x')
    await user.click(boton('Guardar producto'))
    expect(boton('Guardando…')).toBeDisabled()
    expect(equis()).toBeDisabled()
    expect(delPie()).toBeDisabled()
    await cerrar(user)
    expect(onClose).not.toHaveBeenCalled()
    expect(confirmacion()).not.toBeInTheDocument()
  })

  it('si el guardado falla, las vías vuelven a funcionar', async () => {
    const guardado = pendiente(vi.mocked(loadProduct))
    const { user } = abrir()
    await user.type(marca(), 'x')
    await user.click(boton('Guardar producto'))
    await guardado.rechazar(new ApiError(500, 'ERROR', 'No se pudo guardar.'))
    expect(equis()).toBeEnabled()
    expect(delPie()).toBeEnabled()
    await user.keyboard('{Escape}')
    expect(confirmacion()).toBeInTheDocument()
  })

  it('edición: Escape no cierra y al terminar se cierra solo, una vez y sin preguntar', async () => {
    const guardado = pendiente(vi.mocked(editProduct))
    const { user, onClose } = abrir('edición')
    await user.type(marca(), ' x')
    await user.click(boton('Guardar cambios'))
    await user.keyboard('{Escape}')
    expect(onClose).not.toHaveBeenCalled()
    await guardado.resolver({ codigo: '1001' })
    expect(onClose).toHaveBeenCalledOnce()
    expect(confirmacion()).not.toBeInTheDocument()
  })
})

describe('mensajes de campo obligatorio', () => {
  const backend = (field: string, code = 'MISSING') => ({ field, code, message: `Falta cargar el siguiente dato: '${field}'.` })

  async function guardarCon(details: ReturnType<typeof backend>[], preparar?: (user: Usuario) => Promise<void>) {
    vi.mocked(loadProduct).mockRejectedValue(new ApiError(400, 'VALIDATION', details[0].message, details))
    const { user } = abrir()
    await categoriasCargadas()
    await preparar?.(user)
    await user.click(boton('Guardar producto'))
  }

  const elegir = (categoria: string, tipo: string) => async (user: Usuario) => {
    await user.selectOptions(screen.getByLabelText('Categoría'), categoria)
    await user.selectOptions(screen.getByLabelText('Tipo'), tipo)
  }

  it.each<[string, string, string, string, string]>([
    ['nombre', 'Lacteos', 'unitario', 'Nombre del producto', 'Escribí el nombre del producto.'],
    ['marca', 'Lacteos', 'unitario', 'Marca', 'Escribí la marca.'],
    ['categoria', 'Lacteos', 'unitario', 'Categoría', 'Elegí una categoría.'],
    ['tipo', 'Lacteos', 'unitario', 'Tipo', 'Elegí el tipo.'],
    ['precio', 'Lacteos', 'unitario', 'Precio de venta', 'Escribí el precio de venta.'],
    ['precio', 'Lacteos', 'pesable', 'Precio de venta por kilo', 'Escribí el precio por kilo.'],
    ['precio_100g', 'Fiambres', 'pesable', 'Precio de venta por 100 gr', 'Escribí el precio por 100 gr.'],
    ['precio_250g', 'Fiambres', 'pesable', 'Precio por 100 gr (desde 250 gr)', 'Escribí el precio desde 250 gr.'],
    ['cantidad', 'Lacteos', 'unitario', 'Cantidad ingresada', 'Escribí la cantidad ingresada.'],
  ])('%s (%s, %s)', async (campo, categoria, tipo, rotulo, texto) => {
    await guardarCon([backend(campo)], elegir(categoria, tipo))
    const control = screen.getByLabelText(rotulo)
    await waitFor(() => expect(control).toHaveAccessibleDescription(expect.stringContaining(texto)))
    expect(control).toHaveFocus()
    expect(screen.queryByText(/Falta cargar/)).not.toBeInTheDocument()
  })

  it('un error que no es de dato faltante conserva el texto del backend', async () => {
    await guardarCon([{ field: 'marca', code: 'INVALID', message: "El valor cargado en 'marca' es incorrecto." }])
    expect(await screen.findByText("El valor cargado en 'marca' es incorrecto.")).toBeInTheDocument()
  })

  it('un dato faltante sin frase propia conserva el texto del backend', async () => {
    await guardarCon([backend('distribuidor')])
    expect(await screen.findByText("Falta cargar el siguiente dato: 'distribuidor'.")).toBeInTheDocument()
  })
})

describe('foco al cerrar de verdad (desde el botón "+")', () => {
  it.each(VIAS)('sin cambios, %s devuelve el foco a "+"', async (_via, cerrar) => {
    const user = userEvent.setup()
    render(<StrictMode><AddMenu /></StrictMode>)
    await user.click(boton('Añadir productos'))
    await user.click(screen.getByRole('menuitem', { name: 'Añadir un nuevo producto' }))
    await cerrar(user)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(boton('Añadir productos')).toHaveFocus()
  })

  it.each(VIAS)('con cambios, %s y "Cerrar sin guardar" devuelven el foco a "+"', async (_via, cerrar) => {
    const user = userEvent.setup()
    render(<StrictMode><AddMenu /></StrictMode>)
    await user.click(boton('Añadir productos'))
    await user.click(screen.getByRole('menuitem', { name: 'Añadir un nuevo producto' }))
    await user.type(marca(), 'x')
    await cerrar(user)
    await user.click(boton('Cerrar sin guardar'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(boton('Añadir productos')).toHaveFocus()
  })
})
