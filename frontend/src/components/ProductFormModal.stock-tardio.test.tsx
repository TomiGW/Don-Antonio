import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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

import { adjustStock, editProduct, listProducts } from '../api/products'
import ProductFormModal from './ProductFormModal'

type Respuesta = Awaited<ReturnType<typeof listProducts>>
let responder: (r: Respuesta) => void
let fallar: (e: Error) => void

beforeEach(() => {
  vi.mocked(editProduct).mockReset().mockResolvedValue({ codigo: '1001' })
  vi.mocked(adjustStock).mockReset()
  vi.mocked(listProducts).mockReset().mockReturnValue(new Promise((ok, ko) => { responder = ok; fallar = ko }))
})

async function consultar() {
  const onClose = vi.fn()
  const user = userEvent.setup()
  const view = render(<ProductFormModal producto={producto()} onClose={onClose} />)
  await user.click(screen.getByRole('button', { name: 'Desbloquear stock' }))
  const campo = () => screen.getByLabelText<HTMLInputElement>('Stock disponible', { selector: 'input' })
  return { user, onClose, campo, ...view }
}

describe('candado de stock: respuestas tardías', () => {
  it.each(['éxito', 'error'])('si el modal ya se cerró, la respuesta (%s) se descarta sin errores', async (caso) => {
    const consola = vi.spyOn(console, 'error')
    const { unmount } = await consultar()
    unmount()
    await act(async () => {
      if (caso === 'éxito') responder({ items: [producto({ stock: 3 })], total: 1 })
      else fallar(new Error('sin red'))
    })
    expect(consola).not.toHaveBeenCalled()
    consola.mockRestore()
  })

  it('guardar mientras todavía consulta no ajusta el stock', async () => {
    const { user, onClose } = await consultar()
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await act(async () => { responder({ items: [producto({ stock: 3 })], total: 1 }) })
    expect(editProduct).toHaveBeenCalledOnce()
    expect(adjustStock).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('la respuesta lenta desbloquea sin quitarle el foco al campo en el que se está escribiendo', async () => {
    const { user, campo } = await consultar()
    const marca = screen.getByLabelText(/Marca/, { selector: 'input[name="marca"]' })
    await user.click(marca)
    await act(async () => { responder({ items: [producto({ stock: 3 })], total: 1 }) })
    expect(marca).toHaveFocus()
    expect(campo()).not.toHaveAttribute('readonly')
    expect(campo()).toHaveValue('3')
  })
})
