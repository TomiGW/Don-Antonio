import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { producto } from '../test/fixtures'

vi.mock('../api/products', async (orig) => ({
  ...(await orig<typeof import('../api/products')>()),
  suggestProducts: vi.fn().mockResolvedValue({ items: [] }),
  editProduct: vi.fn(),
  adjustStock: vi.fn(),
  listProducts: vi.fn(),
  notifyProductsChanged: vi.fn(),
}))
vi.mock('../api/categories', () => ({
  listCategories: vi.fn().mockResolvedValue({ items: [{ id: 2, nombre: 'Lacteos', tramos: false }] }),
  createCategory: vi.fn(),
}))

import { adjustStock, editProduct, listProducts, notifyProductsChanged } from '../api/products'
import ProductFormModal from './ProductFormModal'

const ERROR_STOCK = "El valor cargado en 'stock' es incorrecto."

beforeEach(() => {
  vi.mocked(editProduct).mockReset().mockResolvedValue({ codigo: '1001' })
  vi.mocked(adjustStock).mockReset().mockResolvedValue({ codigo: '1001', stock: 0 })
  vi.mocked(notifyProductsChanged).mockReset()
  vi.mocked(listProducts).mockReset()
  stockEnServidor(10)
})

/** Stock que devuelve la consulta que hace el candado al abrirse. */
function stockEnServidor(stock: number) {
  vi.mocked(listProducts).mockResolvedValue({ items: [producto({ stock })], total: 1 })
}

function abrir(over: Parameters<typeof producto>[0] = {}) {
  const onClose = vi.fn()
  const user = userEvent.setup()
  const view = render(<ProductFormModal producto={producto(over)} onClose={onClose} />)
  const campo = () => screen.getByLabelText<HTMLInputElement>(/^Stock disponible/, { selector: 'input' })
  const desbloquear = async () => {
    await user.click(screen.getByRole('button', { name: 'Desbloquear stock' }))
    await screen.findByRole('button', { name: 'Bloquear stock' })
  }
  const bloquear = () => user.click(screen.getByRole('button', { name: 'Bloquear stock' }))
  const escribir = async (texto: string) => { await user.clear(campo()); if (texto) await user.type(campo(), texto) }
  const guardar = () => user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  return { user, onClose, campo, desbloquear, bloquear, escribir, guardar, ...view }
}

describe('Edición de producto: stock con candado', () => {
  it.each(['unitario', 'pesable'] as const)('%s: muestra el stock bloqueado al abrir', (tipo) => {
    const { campo } = abrir({ tipo, stock: 7 })
    expect(campo()).toHaveValue('7')
    expect(campo()).toHaveAttribute('readonly')
    expect(screen.getByRole('button', { name: 'Desbloquear stock' })).toHaveAttribute('type', 'button')
  })

  it('bloqueado no admite escritura y guardar no ajusta el stock', async () => {
    const { user, campo, guardar, onClose } = abrir()
    await user.type(campo(), '99')
    expect(campo()).toHaveValue('10')
    await guardar()
    expect(editProduct).toHaveBeenCalledOnce()
    expect(adjustStock).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('el candado desbloquea, da el foco y no envía el formulario', async () => {
    const { campo, desbloquear } = abrir()
    await desbloquear()
    expect(campo()).not.toHaveAttribute('readonly')
    expect(campo()).toHaveFocus()
    expect(editProduct).not.toHaveBeenCalled()
  })

  it.each(['unitario', 'pesable'] as const)('%s: desbloqueado y cambiado llama a adjustStock una vez', async (tipo) => {
    const { desbloquear, escribir, guardar } = abrir({ tipo })
    await desbloquear()
    await escribir('4')
    await guardar()
    expect(adjustStock).toHaveBeenCalledExactlyOnceWith('1001', 4)
  })

  it('permite fijar el stock en 0', async () => {
    const { desbloquear, escribir, guardar } = abrir()
    await desbloquear()
    await escribir('0')
    await guardar()
    expect(adjustStock).toHaveBeenCalledExactlyOnceWith('1001', 0)
  })

  it('desbloqueado sin cambiar el valor no ajusta', async () => {
    const { desbloquear, guardar, onClose } = abrir()
    await desbloquear()
    await guardar()
    expect(adjustStock).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledOnce()
  })

  it.each(['', '   ', '1.000', '1e3', '1.5', '-1', 'abc', '1000001'])('valor inválido "%s": error en el campo y no se guarda nada', async (valor) => {
    const { campo, desbloquear, escribir, guardar, onClose } = abrir()
    await desbloquear()
    await escribir(valor)
    await guardar()
    expect(await screen.findByText(/número entero entre 0 y/)).toBeInTheDocument()
    expect(campo()).toHaveAttribute('aria-invalid', 'true')
    expect(editProduct).not.toHaveBeenCalled()
    expect(adjustStock).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('acepta el máximo (1.000.000) y espacios alrededor', async () => {
    const { desbloquear, escribir, guardar } = abrir()
    await desbloquear()
    await escribir(' 1000000 ')
    await guardar()
    expect(adjustStock).toHaveBeenCalledExactlyOnceWith('1001', 1_000_000)
  })

  it('volver a bloquear restaura el valor y no ajusta', async () => {
    const { campo, desbloquear, bloquear, escribir, guardar } = abrir()
    await desbloquear()
    await escribir('55')
    await bloquear()
    expect(campo()).toHaveValue('10')
    expect(campo()).toHaveAttribute('readonly')
    await guardar()
    expect(adjustStock).not.toHaveBeenCalled()
  })

  it('al desbloquear consulta el stock actual y lo usa como base', async () => {
    stockEnServidor(7)
    const { campo, desbloquear, bloquear, escribir, guardar } = abrir({ stock: 10 })
    await desbloquear()
    expect(listProducts).toHaveBeenCalledExactlyOnceWith({ q: '1001', limit: 200 })
    expect(campo()).toHaveValue('7')
    await escribir('3')
    await bloquear()
    expect(campo()).toHaveValue('7')
    await desbloquear()
    await guardar()
    expect(adjustStock).not.toHaveBeenCalled()
  })

  it.each([
    ['la consulta falla', () => vi.mocked(listProducts).mockRejectedValue(new Error('sin red'))],
    ['solo vuelve otro código', () => vi.mocked(listProducts).mockResolvedValue({ items: [producto({ codigo: '10010' })], total: 1 })],
  ])('si %s queda bloqueado y avisa', async (_caso, preparar) => {
    preparar()
    const { user, campo } = abrir()
    await user.click(screen.getByRole('button', { name: 'Desbloquear stock' }))
    expect(await screen.findByText(/No se pudo consultar el stock actual/)).toBeInTheDocument()
    expect(campo()).toHaveAttribute('readonly')
    expect(screen.getByRole('button', { name: 'Desbloquear stock' })).toBeEnabled()
  })

  it('mientras consulta sigue bloqueado y no repite la consulta', async () => {
    let responder!: (r: Awaited<ReturnType<typeof listProducts>>) => void
    vi.mocked(listProducts).mockReturnValue(new Promise((r) => { responder = r }))
    const { user, campo } = abrir()
    const candado = screen.getByRole('button', { name: 'Desbloquear stock' })
    await user.click(candado)
    await user.click(candado)
    expect(listProducts).toHaveBeenCalledOnce()
    expect(campo()).toHaveAttribute('readonly')
    responder({ items: [producto({ stock: 8 })], total: 1 })
    await waitFor(() => expect(campo()).not.toHaveAttribute('readonly'))
    expect(campo()).toHaveValue('8')
  })

  it('al reabrir el modal arranca bloqueado y con el valor original', async () => {
    const primero = abrir()
    await primero.desbloquear()
    await primero.escribir('55')
    primero.unmount()
    const { campo } = abrir()
    expect(campo()).toHaveValue('10')
    expect(campo()).toHaveAttribute('readonly')
  })

  it('en carga nueva no hay candado ni campo de stock disponible', () => {
    render(<ProductFormModal onClose={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Desbloquear stock' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Stock disponible')).not.toBeInTheDocument()
  })
})

describe('Edición de producto: errores y riesgos del ajuste (comportamiento actual)', () => {
  const rechazar = () => vi.mocked(adjustStock).mockRejectedValue(
    new ApiError(400, 'VALIDATION', ERROR_STOCK, [{ field: 'stock', code: 'INVALID', message: ERROR_STOCK }]),
  )

  it('el error del backend se muestra junto al campo y se limpia al escribir o al bloquear', async () => {
    rechazar()
    const { campo, desbloquear, bloquear, escribir, guardar, onClose } = abrir()
    await desbloquear()
    await escribir('3')
    await guardar()
    expect(await screen.findByText(ERROR_STOCK)).toBeInTheDocument()
    expect(campo()).toHaveAttribute('aria-invalid', 'true')
    expect(onClose).not.toHaveBeenCalled()
    await escribir('2')
    expect(screen.queryByText(ERROR_STOCK)).not.toBeInTheDocument()
    await guardar()
    expect(await screen.findByText(ERROR_STOCK)).toBeInTheDocument()
    await bloquear()
    expect(screen.queryByText(ERROR_STOCK)).not.toBeInTheDocument()
  })

  it('si falla el ajuste, avisa igual que el catálogo cambió y el modal queda abierto', async () => {
    rechazar()
    const { desbloquear, escribir, guardar, onClose } = abrir()
    await desbloquear()
    await escribir('3')
    await guardar()
    await screen.findByText(ERROR_STOCK)
    expect(editProduct).toHaveBeenCalledOnce()
    expect(notifyProductsChanged).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('si falla la edición del catálogo no ajusta ni avisa', async () => {
    vi.mocked(editProduct).mockRejectedValue(new ApiError(409, 'DUPLICATE_PRODUCT', 'Ya existe.'))
    const { desbloquear, escribir, guardar, onClose } = abrir()
    await desbloquear()
    await escribir('3')
    await guardar()
    await screen.findByText('Ya existe.')
    expect(adjustStock).not.toHaveBeenCalled()
    expect(notifyProductsChanged).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('si el stock bajó desde que se abrió la lista, escribir el valor anterior sí se envía', async () => {
    stockEnServidor(7)
    const { desbloquear, escribir, guardar } = abrir({ stock: 10 })
    await desbloquear()
    await escribir('10')
    await guardar()
    expect(adjustStock).toHaveBeenCalledExactlyOnceWith('1001', 10)
  })
})
