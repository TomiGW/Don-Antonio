import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { producto } from '../test/fixtures'
import { previewSimulado } from '../test/preview'
import { formatMoney } from '../utils/format'

vi.mock('../api/products', async (orig) => ({
  ...(await orig<typeof import('../api/products')>()),
  suggestProducts: vi.fn(),
  previewPrice: vi.fn(),
  listProducts: vi.fn(),
  loadProduct: vi.fn(),
  editProduct: vi.fn(),
  adjustStock: vi.fn(),
}))
vi.mock('../api/categories', () => ({
  listCategories: vi.fn().mockResolvedValue({
    items: [{ id: 1, nombre: 'Fiambres', tramos: true }, { id: 2, nombre: 'Panificados', tramos: false }],
  }),
  createCategory: vi.fn(),
}))

import { adjustStock, editProduct, listProducts, loadProduct, notifyProductsChanged, previewPrice, suggestProducts } from '../api/products'
import Calculadora from './Calculadora'

const plano = (s: string) => s.replace(/\s+/g, ' ').trim()
const pesos = (n: number) => plano(formatMoney(n))
const espera = { timeout: 3000 }
const PAN = producto({
  codigo: '1002', nombre: 'Pan', categoria: 'Panificados', tipo: 'pesable', precio: 3000, precio_costo: 25000, peso_pieza_kg: 10, margen_kg_pct: 30,
})
/** El panel "Producto cargado" o "Producto suelto" (el otro queda montado pero oculto). */
const visible = () => within(document.querySelector<HTMLElement>('.calc-pagina > div:not([hidden]):has(.calc)')!)

beforeEach(() => {
  vi.mocked(previewPrice).mockReset().mockImplementation(async (req) => previewSimulado(req))
  vi.mocked(suggestProducts).mockReset().mockResolvedValue({ items: [PAN] })
  vi.mocked(listProducts).mockReset().mockResolvedValue({ items: [PAN], total: 1 })
  vi.mocked(editProduct).mockReset().mockResolvedValue({ codigo: '1002' })
  vi.mocked(loadProduct).mockReset()
  vi.mocked(adjustStock).mockReset()
})

async function elegirPan() {
  const user = userEvent.setup()
  render(<Calculadora />)
  await user.type(screen.getByLabelText('Nombre o código'), 'pan')
  await user.click(await screen.findByRole('option', { name: /Pan/ }, espera))
  const usar = () => visible().getByRole<HTMLButtonElement>('button', { name: /Usar el calculado|Ya estás usando/ })
  await waitFor(() => expect(usar()).toBeEnabled(), espera)
  return { user, usar }
}
const nada = () => {
  expect(editProduct).not.toHaveBeenCalled()
  expect(loadProduct).not.toHaveBeenCalled()
  expect(adjustStock).not.toHaveBeenCalled()
}
const confirmacion = () => screen.getByRole('dialog', { name: '¿Usar el precio calculado?' })

describe('producto cargado', () => {
  it('estado vacío y sin consultas', () => {
    render(<Calculadora />)
    expect(screen.getByText('Elegí un producto para ver su precio sugerido.')).toBeInTheDocument()
    expect(previewPrice).not.toHaveBeenCalled()
  })

  it('al elegir muestra el precio de hoy, el sugerido y la ganancia, sin escribir nada', async () => {
    await elegirPan()
    const t = plano(document.body.textContent!)
    expect(t).toContain(`Hoy: ${pesos(3000)} el kilo`)
    expect(t).toContain(`${pesos(3250)} por kilo`)
    expect(t).toContain('Con el precio de hoy, ganás 20%')
    nada()
  })

  it('confirmación con la tabla Hoy/Nuevo; Cancelar no escribe', async () => {
    const { user, usar } = await elegirPan()
    await user.click(usar())
    const filas = within(confirmacion()).getAllByRole('row').map((f) => plano(f.textContent!))
    expect(filas).toHaveLength(2)
    expect(filas[1]).toContain('Precio por kilo')
    expect(filas[1]).toContain(pesos(3000))
    expect(filas[1]).toContain(pesos(3250))
    await user.click(within(confirmacion()).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    nada()
  })

  it('confirmar guarda solo lo que cambia y no toca el stock', async () => {
    const { user, usar } = await elegirPan()
    await user.click(usar())
    await user.click(within(confirmacion()).getByRole('button', { name: 'Sí, guardar' }))
    expect(editProduct).toHaveBeenCalledExactlyOnceWith('1002', { precio: '3250' })
    expect(adjustStock).not.toHaveBeenCalled()
    expect(await screen.findByText(/Listo: se guardaron/)).toBeInTheDocument()
  })

  it('costo nuevo: entra en la tabla y en el guardado, con el aviso "Ganás menos" cuando corresponde', async () => {
    const { user, usar } = await elegirPan()
    const costo = screen.getAllByLabelText('Costo de la pieza entera')[0]!
    await user.clear(costo)
    await user.type(costo, '30000')
    await waitFor(() => expect(usar()).toBeEnabled(), espera)
    await waitFor(() => expect(plano(document.body.textContent!)).toContain(`${pesos(3900)} por kilo`), espera)
    await user.click(usar())
    expect(within(confirmacion()).getByRole('rowheader', { name: 'Costo' })).toBeInTheDocument()
    await user.click(within(confirmacion()).getByRole('button', { name: 'Sí, guardar' }))
    expect(editProduct).toHaveBeenCalledExactlyOnceWith('1002', { precio: '3900', precio_costo: '30000' })
  })

  it('si falla el guardado, el error queda en la confirmación y no se anuncia éxito', async () => {
    vi.mocked(editProduct).mockRejectedValue(new Error('x'))
    const { user, usar } = await elegirPan()
    await user.click(usar())
    await user.click(within(confirmacion()).getByRole('button', { name: 'Sí, guardar' }))
    expect(await within(confirmacion()).findByRole('alert')).toHaveTextContent('No se pudo guardar. Volvé a intentar.')
    expect(screen.queryByText(/Listo: se guardaron/)).not.toBeInTheDocument()
    expect(within(confirmacion()).getByRole('button', { name: 'Sí, guardar' })).toBeEnabled()
  })

  it('búsqueda sin resultados ofrece calcular un producto suelto', async () => {
    vi.mocked(suggestProducts).mockResolvedValue({ items: [] })
    const user = userEvent.setup()
    render(<Calculadora />)
    await user.type(screen.getByLabelText('Nombre o código'), 'zzz')
    await user.click(await screen.findByRole('button', { name: 'Calcular como producto suelto' }, espera))
    expect(visible().getByRole('button', { name: 'Fiambre' })).toBeInTheDocument()
  })

  it('búsqueda con error: mensaje y "Reintentar"', async () => {
    vi.mocked(suggestProducts).mockRejectedValueOnce(new Error('x'))
    const user = userEvent.setup()
    render(<Calculadora />)
    await user.type(screen.getByLabelText('Nombre o código'), 'pan')
    await screen.findByText('No se pudieron buscar los productos.', undefined, espera)
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByRole('option', { name: /Pan/ }, espera)).toBeInTheDocument()
  })

  it('lo escrito se conserva aunque cambie otro producto', async () => {
    const { user } = await elegirPan()
    const costo = screen.getAllByLabelText('Costo de la pieza entera')[0]!
    await user.clear(costo)
    await user.type(costo, '30000')
    await act(async () => { notifyProductsChanged() })
    expect(costo).toHaveValue('30000')
  })
})

describe('producto suelto', () => {
  async function suelto() {
    const user = userEvent.setup()
    render(<Calculadora />)
    await user.click(visible().getByRole('button', { name: 'Producto suelto' }))
    const escribir = async (label: string | RegExp, valor: string) => user.type(visible().getByLabelText(label, { selector: 'input' }), valor)
    const usar = () => visible().getByRole<HTMLButtonElement>('button', { name: 'Usar el calculado' })
    return { user, escribir, usar }
  }

  it('fiambre: abre el alta precargada y no guarda hasta "Guardar"', async () => {
    const { user, escribir, usar } = await suelto()
    await user.click(visible().getByRole('button', { name: 'Fiambre' }))
    await escribir('Costo de la pieza entera', '20000')
    await escribir('Peso de la pieza, en kg', '4')
    await escribir('% de ganancia: menos de 250 g', '60')
    await escribir('% de ganancia: llevando 250 g o más', '30')
    await waitFor(() => expect(usar()).toBeEnabled(), espera)
    await user.click(usar())
    const alta = within(await screen.findByRole('dialog', { name: 'Añadir un nuevo producto' }))
    await waitFor(() => expect(alta.getByLabelText('Precio de venta por 100 gr')).toHaveValue('800'))
    expect(alta.getByLabelText('Precio por 100 gr (desde 250 gr)')).toHaveValue('650')
    expect(alta.getByLabelText('Costo de la pieza entera', { selector: 'input' })).toHaveValue('20000')
    nada()
    // Cuenta como cambios sin guardar.
    await user.click(alta.getByText('Cerrar', { selector: 'button' }))
    expect(screen.getByRole('dialog', { name: '¿Cerrar sin guardar?' })).toBeInTheDocument()
  })

  it('unitario: el alta lleva el % y, al elegir categoría, el precio sugerido ya está puesto', async () => {
    const { user, escribir, usar } = await suelto()
    await escribir('Costo por unidad', '900')
    await escribir('% de ganancia sobre el costo', '30')
    await waitFor(() => expect(usar()).toBeEnabled(), espera)
    await user.click(usar())
    const alta = within(await screen.findByRole('dialog', { name: 'Añadir un nuevo producto' }))
    expect(alta.getByLabelText('% de ganancia sobre el costo')).toHaveValue('30')
    await alta.findByRole('option', { name: 'Panificados' })
    await user.selectOptions(alta.getByLabelText(/^Categoría/, { selector: 'select' }), 'Panificados')
    expect(alta.getByLabelText('Precio de venta')).toHaveValue('1170')
    nada()
  })

  it('lo escrito se conserva al ir a "Producto cargado" y volver', async () => {
    const { user, escribir } = await suelto()
    await escribir('Costo por unidad', '900')
    await user.click(visible().getByRole('button', { name: 'Producto cargado' }))
    await user.click(visible().getByRole('button', { name: 'Producto suelto' }))
    expect(visible().getByLabelText('Costo por unidad', { selector: 'input' })).toHaveValue('900')
  })
})
