import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { producto, SUGERIDOS } from '../test/fixtures'

vi.mock('../api/products', async (orig) => ({
  ...(await orig<typeof import('../api/products')>()),
  suggestProducts: vi.fn(),
  loadProduct: vi.fn(),
  editProduct: vi.fn(),
  notifyProductsChanged: vi.fn(),
}))
vi.mock('../api/categories', () => ({
  listCategories: vi.fn().mockResolvedValue({ items: [{ id: 1, nombre: 'Lacteos', tramos: false }] }),
  createCategory: vi.fn(),
}))

import { editProduct, loadProduct, suggestProducts } from '../api/products'
import ProductFormModal from './ProductFormModal'

beforeEach(() => {
  vi.mocked(suggestProducts).mockReset().mockResolvedValue({ items: SUGERIDOS })
  vi.mocked(loadProduct).mockReset().mockResolvedValue({ codigo: '2000', accion: 'created', stock: 1 })
  vi.mocked(editProduct).mockReset().mockResolvedValue({ codigo: '1001' })
})

const nombre = () => screen.getByLabelText<HTMLInputElement>('Nombre del producto')
const marca = () => screen.getByLabelText<HTMLInputElement>('Marca')
const lista = () => screen.queryByRole('listbox')
const sumando = () => screen.queryByText(/Sumando stock al producto/)
/** Espera más que la demora del autocompletado (250 ms), para detectar listas que se abren tarde. */
const pasarDemora = () => new Promise((r) => setTimeout(r, 350))

async function escribirNombre(texto = 'que') {
  const onClose = vi.fn()
  const user = userEvent.setup()
  render(<ProductFormModal onClose={onClose} />)
  await user.type(nombre(), texto)
  return { user, onClose }
}

async function conLista() {
  const r = await escribirNombre()
  await screen.findByRole('listbox')
  return r
}

/** El Enter del nombre no tiene que haber enviado ni elegido nada, y tiene que haber pasado a "Marca". */
function esperarPasoAMarca(texto = 'que') {
  expect(marca()).toHaveFocus()
  expect(nombre()).toHaveValue(texto)
  expect(lista()).not.toBeInTheDocument()
  expect(sumando()).not.toBeInTheDocument()
  expect(loadProduct).not.toHaveBeenCalled()
}

describe('Carga de producto: teclado en "Nombre del producto"', () => {
  it('Enter sin sugerencia resaltada cierra la lista, conserva el texto, pasa a Marca y no envía', async () => {
    const { user, onClose } = await conLista()
    await user.keyboard('{Enter}')
    esperarPasoAMarca()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('después del Enter se puede seguir completando y guardar como producto nuevo', async () => {
    const { user } = await conLista()
    await user.keyboard('{Enter}')
    await user.keyboard('Marca Demo')
    expect(marca()).toHaveValue('Marca Demo')
    await user.click(screen.getByRole('button', { name: 'Guardar producto' }))
    expect(loadProduct).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ nombre: 'que', marca: 'Marca Demo' }), undefined)
  })

  it('Enter antes de que lleguen los resultados pasa a Marca y la lista no se abre después', async () => {
    const { user } = await escribirNombre()
    await user.keyboard('{Enter}')
    await pasarDemora()
    esperarPasoAMarca()
  })

  it('Enter sin coincidencias pasa a Marca y no envía', async () => {
    vi.mocked(suggestProducts).mockResolvedValue({ items: [] })
    const { user } = await escribirNombre('producto nuevo')
    await pasarDemora()
    await user.keyboard('{Enter}')
    esperarPasoAMarca('producto nuevo')
  })

  it('Tab pasa directo a Marca, sin recorrer las sugerencias', async () => {
    const { user } = await conLista()
    await user.tab()
    esperarPasoAMarca()
  })

  it.each([
    ['{ArrowDown}', 0],
    ['{ArrowDown}{ArrowDown}', 1],
    ['{ArrowDown}{ArrowDown}{ArrowUp}', 0],
  ])('%s y Enter elige la sugerencia resaltada, sin enviar', async (teclas, indice) => {
    const { user } = await conLista()
    await user.keyboard(teclas)
    expect(nombre()).toHaveFocus()
    await user.keyboard('{Enter}')
    const elegido = SUGERIDOS[indice]
    expect(sumando()).toHaveTextContent(elegido.codigo)
    expect(nombre()).toHaveValue(elegido.nombre)
    expect(marca()).toHaveValue(elegido.marca)
    expect(lista()).not.toBeInTheDocument()
    expect(loadProduct).not.toHaveBeenCalled()
  })

  it('elegir con teclado deja el formulario igual que elegir con clic', async () => {
    const campos = () => [...document.querySelectorAll<HTMLInputElement>('form input, form select, form textarea')]
      .map((c) => [c.name, c.value])
    const { user } = await conLista()
    await user.keyboard('{ArrowDown}{Enter}')
    const conTeclado = campos()
    await user.click(screen.getByRole('button', { name: 'Cargar como nuevo' }))
    await user.type(nombre(), 'que')
    await user.click(await screen.findByRole('option', { name: /Queso cremoso ·/ }))
    expect(campos()).toEqual(conTeclado)
  })

  it('seguir escribiendo quita el resaltado: Enter ya no elige', async () => {
    const { user } = await conLista()
    await user.keyboard('{ArrowDown}')
    await user.keyboard('s')
    await pasarDemora()
    await user.keyboard('{Enter}')
    esperarPasoAMarca('ques')
  })

  it('con la lista cerrada por Escape, Enter no elige lo que estaba resaltado', async () => {
    const { user, onClose } = await conLista()
    await user.keyboard('{ArrowDown}{Escape}')
    expect(lista()).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    await user.keyboard('{Enter}')
    esperarPasoAMarca()
  })

  it('el clic en una sugerencia sigue igual', async () => {
    const { user } = await conLista()
    await user.click(screen.getByRole('option', { name: /Queso crema ·/ }))
    expect(sumando()).toHaveTextContent('1003')
    expect(loadProduct).not.toHaveBeenCalled()
  })

  it('Enter en otro campo sigue enviando el formulario', async () => {
    const { user } = await conLista()
    await user.keyboard('{Enter}')
    await user.keyboard('Marca Demo{Enter}')
    await waitFor(() => expect(loadProduct).toHaveBeenCalledOnce())
  })
})

describe('Edición de producto: el nombre no cambia su comportamiento', () => {
  it('Enter en el nombre envía el formulario', async () => {
    const user = userEvent.setup()
    render(<ProductFormModal producto={producto()} onClose={() => {}} />)
    await user.type(nombre(), ' x{Enter}')
    await waitFor(() => expect(editProduct).toHaveBeenCalledOnce())
    expect(suggestProducts).not.toHaveBeenCalled()
  })
})
