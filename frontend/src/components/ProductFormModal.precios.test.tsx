import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { producto } from '../test/fixtures'

vi.mock('../api/products', async (orig) => ({
  ...(await orig<typeof import('../api/products')>()),
  suggestProducts: vi.fn().mockResolvedValue({ items: [] }),
  loadProduct: vi.fn(),
  editProduct: vi.fn(),
  adjustStock: vi.fn(),
  notifyProductsChanged: vi.fn(),
}))
vi.mock('../api/categories', () => ({
  listCategories: vi.fn().mockResolvedValue({
    items: [{ id: 1, nombre: 'Fiambres', tramos: true }, { id: 2, nombre: 'Panificados', tramos: false }],
  }),
  createCategory: vi.fn(),
}))

import { editProduct, loadProduct, suggestProducts } from '../api/products'
import ProductFormModal from './ProductFormModal'

const AVISO = 'El precio llevando 250 gr o más es mayor que el común. Revisá que los dos sean por 100 gr.'
const P100 = 'Precio de venta por 100 gr'
const P250 = 'Precio por 100 gr (desde 250 gr)'

const aviso = () => screen.queryByText(AVISO)
const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label, { selector: 'input' })
const fiambre = (p100: number, p250: number) =>
  producto({ nombre: 'Jamón', categoria: 'Fiambres', tipo: 'pesable', precio: null, precio_100g: p100, precio_250g: p250 })

beforeEach(() => {
  vi.mocked(loadProduct).mockReset().mockResolvedValue({ codigo: '1001', accion: 'created', stock: 1 })
  vi.mocked(editProduct).mockReset().mockResolvedValue({ codigo: '1001' })
  vi.mocked(suggestProducts).mockReset().mockResolvedValue({ items: [] })
})

async function alta() {
  const user = userEvent.setup()
  render(<ProductFormModal onClose={vi.fn()} />)
  await screen.findByRole('option', { name: 'Fiambres' })
  const elegir = async (categoria: string, tipo: 'unitario' | 'pesable') => {
    await user.selectOptions(screen.getByLabelText(/^Categoría/, { selector: 'select' }), categoria)
    await user.selectOptions(screen.getByLabelText(/^Tipo/, { selector: 'select' }), tipo)
  }
  const escribir = async (label: string, texto: string) => {
    await user.clear(input(label))
    if (texto) await user.type(input(label), texto)
  }
  const precios = async (p100: string, p250: string) => { await escribir(P100, p100); await escribir(P250, p250) }
  return { user, elegir, escribir, precios }
}

describe('alta: aviso cuando el precio por 250 gr o más supera al común', () => {
  it.each([
    ['800', '900'], ['900', '1000'], ['800,50', '800,51'], ['800', '800.01'], [' 900 ', ' 1000 '],
  ])('%s / %s: muestra el aviso con role="status"', async (p100, p250) => {
    const { elegir, precios } = await alta()
    await elegir('Fiambres', 'pesable')
    await precios(p100, p250)
    expect(screen.getByText(AVISO).closest('[role="status"]')).not.toBeNull()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it.each([
    ['800', '800'], ['800', '800,00'], ['800', '760'], ['1000', '900'], ['800,51', '800,50'],
    ['', '900'], ['800', ''], ['', ''], ['abc', '900'], ['800', 'abc'], ['800', '1.000,00'],
    ['800', '900,123'], ['800', '1e3'], ['-1', '900'],
  ])('"%s" / "%s": sin aviso', async (p100, p250) => {
    const { elegir, precios } = await alta()
    await elegir('Fiambres', 'pesable')
    await precios(p100, p250)
    expect(aviso()).not.toBeInTheDocument()
  })

  it('aparece y desaparece al corregir', async () => {
    const { elegir, precios, escribir } = await alta()
    await elegir('Fiambres', 'pesable')
    await precios('800', '900')
    expect(aviso()).toBeInTheDocument()
    await escribir(P250, '700')
    expect(aviso()).not.toBeInTheDocument()
  })

  it.each([
    ['Fiambres', 'unitario'], ['Panificados', 'pesable'], ['Panificados', 'unitario'],
  ] as const)('al pasar a %s %s el aviso desaparece aunque los precios queden en el estado', async (categoria, tipo) => {
    const { elegir, precios } = await alta()
    await elegir('Fiambres', 'pesable')
    await precios('800', '900')
    await elegir(categoria, tipo)
    expect(aviso()).not.toBeInTheDocument()
  })

  it('no bloquea guardar: se envían los precios como están y el aviso se limpia tras cargar', async () => {
    const { user, elegir, precios } = await alta()
    await elegir('Fiambres', 'pesable')
    await precios('800', '900')
    const guardar = screen.getByRole('button', { name: 'Guardar producto' })
    expect(guardar).toBeEnabled()
    await user.click(guardar)
    expect(loadProduct).toHaveBeenCalledOnce()
    expect(vi.mocked(loadProduct).mock.calls[0]![0]).toMatchObject({ precio_100g: '800', precio_250g: '900' })
    expect(await screen.findByText(/Producto cargado correctamente/)).toBeInTheDocument()
    expect(aviso()).not.toBeInTheDocument()
  })

  it('al elegir del autocompletado un existente con precios invertidos muestra el aviso', async () => {
    vi.mocked(suggestProducts).mockResolvedValue({ items: [fiambre(800, 900)] })
    const { user } = await alta()
    await user.type(input('Nombre del producto'), 'Jam')
    const opcion = await screen.findByRole('option', { name: /Jamón/ })
    await user.click(opcion)
    const form = screen.getByRole('dialog')
    expect(within(form).getByText(AVISO)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sumar stock' })).toBeEnabled()
  })
})

describe('edición: aviso de precio por 250 gr o más', () => {
  async function editar(p100: number, p250: number) {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<ProductFormModal producto={fiambre(p100, p250)} onClose={onClose} />)
    await screen.findByLabelText(P100, { selector: 'input' })
    return { user, onClose }
  }

  it('se ve al abrir un producto ya guardado con precios invertidos', async () => {
    await editar(800, 900)
    expect(screen.getByText(AVISO).closest('[role="status"]')).not.toBeNull()
  })

  it.each([[800, 800], [800, 760]])('%d / %d: sin aviso', async (p100, p250) => {
    await editar(p100, p250)
    expect(aviso()).not.toBeInTheDocument()
  })

  it('no bloquea guardar los cambios', async () => {
    const { user, onClose } = await editar(800, 900)
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(editProduct).toHaveBeenCalledOnce()
    expect(vi.mocked(editProduct).mock.calls[0]![1]).toMatchObject({ precio_100g: '800', precio_250g: '900' })
    expect(onClose).toHaveBeenCalledOnce()
  })
})

describe('importes con decimales: se ven con coma y se envían como se recibieron', () => {
  const conDecimales = producto({ nombre: 'Pan', categoria: 'Panificados', precio: 1170.5, precio_costo: 900.25 })
  const esperado = { precio: '1170.5', precio_costo: '900.25' }

  async function editar() {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<ProductFormModal producto={conDecimales} onClose={onClose} />)
    await screen.findByRole('option', { name: 'Panificados' })
    expect(input('Precio de venta')).toHaveValue('1170,50')
    expect(input('Costo por unidad')).toHaveValue('900,25')
    return { user, onClose }
  }

  it('cerrar sin tocar nada no pregunta', async () => {
    const { user, onClose } = await editar()
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onClose).toHaveBeenCalled()
    expect(screen.queryByRole('dialog', { name: '¿Cerrar sin guardar?' })).not.toBeInTheDocument()
  })

  it('al guardar la edición van con punto', async () => {
    const { user } = await editar()
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(editProduct).toHaveBeenCalledWith(conDecimales.codigo, expect.objectContaining(esperado))
  })

  it('al sumar stock a un existente van con punto', async () => {
    vi.mocked(suggestProducts).mockResolvedValue({ items: [conDecimales] })
    const { user } = await alta()
    await user.type(screen.getByLabelText('Nombre del producto'), 'Pan')
    await user.click(await screen.findByRole('option', { name: /Pan.*stock/ }))
    expect(input('Precio de venta')).toHaveValue('1170,50')
    await user.type(input('Cantidad ingresada'), '2')
    await user.click(screen.getByRole('button', { name: 'Sumar stock' }))
    expect(loadProduct).toHaveBeenCalledWith(expect.objectContaining(esperado), conDecimales.codigo)
  })
})
