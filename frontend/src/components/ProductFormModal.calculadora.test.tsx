import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { producto } from '../test/fixtures'
import { previewSimulado } from '../test/preview'
import { formatMoney } from '../utils/format'

vi.mock('../api/products', async (orig) => ({
  ...(await orig<typeof import('../api/products')>()),
  suggestProducts: vi.fn().mockResolvedValue({ items: [] }),
  previewPrice: vi.fn(),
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

import { editProduct, loadProduct, previewPrice, suggestProducts, type PricePreview, type Producto } from '../api/products'
import ProductFormModal from './ProductFormModal'

const plano = (s: string) => s.replace(/\s+/g, ' ').trim()
const pesos = (n: number) => plano(formatMoney(n))
const texto = () => plano(screen.getByRole('dialog').textContent!)
const espera = { timeout: 3000 }
const input = (label: string | RegExp) => screen.getByLabelText<HTMLInputElement>(label, { selector: 'input' })
const usar = () => screen.getByRole<HTMLButtonElement>('button', { name: /Usar el calculado|Ya estás usando el calculado/ })

const COSTO_U = 'Costo por unidad'
const COSTO_P = 'Costo de la pieza entera'
const PESO = 'Peso de la pieza, en kg'
const MERMA = /^Merma/
const PCT = '% de ganancia sobre el costo'
const PCT_MENOR = '% de ganancia: menos de 250 g'
const PCT_DESDE = '% de ganancia: llevando 250 g o más'
const P100 = 'Precio de venta por 100 gr'
const P250 = 'Precio por 100 gr (desde 250 gr)'

beforeEach(() => {
  vi.mocked(previewPrice).mockReset().mockImplementation(async (req) => previewSimulado(req))
  vi.mocked(loadProduct).mockReset().mockResolvedValue({ codigo: '1001', accion: 'created', stock: 1 })
  vi.mocked(editProduct).mockReset().mockResolvedValue({ codigo: '1001' })
})

async function abrir(prop?: Producto) {
  const user = userEvent.setup()
  const onClose = vi.fn()
  render(<ProductFormModal producto={prop} onClose={onClose} />)
  await screen.findByRole('option', { name: 'Fiambres' })
  const elegir = async (categoria: string, tipo: 'unitario' | 'pesable') => {
    await user.selectOptions(screen.getByLabelText(/^Categoría/, { selector: 'select' }), categoria)
    await user.selectOptions(screen.getByLabelText(/^Tipo/, { selector: 'select' }), tipo)
  }
  const escribir = async (label: string | RegExp, valor: string) => {
    await user.clear(input(label))
    if (valor) await user.type(input(label), valor)
  }
  return { user, onClose, elegir, escribir }
}

const pan = (over: Partial<Producto> = {}) => producto({
  nombre: 'Pan', categoria: 'Panificados', tipo: 'pesable', precio: 3250, precio_costo: 25000, peso_pieza_kg: 10, margen_kg_pct: 30, ...over,
})
const jamon = (over: Partial<Producto> = {}) => producto({
  nombre: 'Jamón', categoria: 'Fiambres', tipo: 'pesable', precio: null, precio_100g: 800, precio_250g: 650, precio_costo: 20000,
  peso_pieza_kg: 4, margen_menor_250_pct: 60, margen_desde_250_pct: 30, ...over,
})

describe('rótulos según la forma de vender', () => {
  it('unitario: costo por unidad, sin datos de pieza', async () => {
    const { elegir } = await abrir()
    await elegir('Panificados', 'unitario')
    expect(input(COSTO_U)).toBeInTheDocument()
    expect(input(PCT)).toBeInTheDocument()
    expect(input('Precio de venta')).toBeInTheDocument()
    expect(input('Cantidad ingresada')).toBeInTheDocument()
    expect(screen.queryByLabelText(PESO)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(MERMA)).not.toBeInTheDocument()
  })

  it('pesable por kilo: costo de la pieza, peso, merma y un %', async () => {
    const { elegir } = await abrir()
    await elegir('Panificados', 'pesable')
    for (const l of [COSTO_P, PESO, MERMA, PCT, 'Precio de venta por kilo', 'Cantidad ingresada (piezas)']) expect(input(l)).toBeInTheDocument()
    expect(screen.queryByLabelText(PCT_MENOR)).not.toBeInTheDocument()
  })

  it('fiambre: dos % y dos precios cada 100 g, sin "% por kilo"', async () => {
    const { elegir } = await abrir()
    await elegir('Fiambres', 'pesable')
    for (const l of [COSTO_P, PESO, MERMA, PCT_MENOR, PCT_DESDE, P100, P250]) expect(input(l)).toBeInTheDocument()
    expect(screen.queryByLabelText(PCT)).not.toBeInTheDocument()
  })
})

describe('"Usar el calculado" y la independencia entre costo y precios', () => {
  it('unitario: sugiere, no toca el precio hasta apretar el botón, y al apretarlo lo escribe', async () => {
    const { user, elegir, escribir } = await abrir()
    await elegir('Panificados', 'unitario')
    await escribir(COSTO_U, '900')
    await escribir(PCT, '30')
    await waitFor(() => expect(usar()).toBeEnabled(), espera)
    expect(texto()).toContain(`Cada unidad${pesos(1170)}`)
    expect(input('Precio de venta')).toHaveValue('')
    await user.click(usar())
    expect(input('Precio de venta')).toHaveValue('1170')
    expect(input(COSTO_U)).toHaveValue('900')
    expect(screen.getByRole('button', { name: 'Ya estás usando el calculado' })).toBeDisabled()
    expect(loadProduct).not.toHaveBeenCalled()
  })

  it('cambiar el precio no toca el costo y cambiar el costo no toca el precio', async () => {
    const { elegir, escribir } = await abrir()
    await elegir('Panificados', 'unitario')
    await escribir('Precio de venta', '1500')
    await escribir(COSTO_U, '900')
    await escribir(PCT, '30')
    await waitFor(() => expect(usar()).toBeEnabled(), espera)
    expect(input('Precio de venta')).toHaveValue('1500')
    await escribir('Precio de venta', '2000')
    expect(input(COSTO_U)).toHaveValue('900')
    await escribir(COSTO_U, '1000')
    await waitFor(() => expect(texto()).toContain(`Cada unidad${pesos(1300)}`), espera)
    expect(input('Precio de venta')).toHaveValue('2000')
  })

  it('fiambre: escribe los dos precios de 100 g, con coma en los centavos', async () => {
    const { user, elegir, escribir } = await abrir()
    await elegir('Fiambres', 'pesable')
    await escribir(COSTO_P, '20000')
    await escribir(PESO, '4')
    await escribir(MERMA, '10')
    await escribir(PCT_MENOR, '60')
    await escribir(PCT_DESDE, '30')
    await waitFor(() => expect(usar()).toBeEnabled(), espera)
    await user.click(usar())
    expect(input(P100)).toHaveValue('888,89')
    expect(input(P250)).toHaveValue('722,22')
    expect(input(COSTO_P)).toHaveValue('20000')
    expect(texto()).toContain('De la pieza vendés 3,6 kg')
  })

  it('con un solo % de fiambre no deja usar el calculado y lo explica', async () => {
    const { elegir, escribir } = await abrir()
    await elegir('Fiambres', 'pesable')
    await escribir(COSTO_P, '20000')
    await escribir(PESO, '4')
    await escribir(PCT_MENOR, '60')
    await screen.findByText('Falta un % de ganancia para sugerir los dos precios de 100 g.', undefined, espera)
    expect(usar()).toBeDisabled()
  })
})

describe('datos faltantes o inválidos: no se consulta al servidor', () => {
  it.each([
    ['sin costo', '', '4', '10', 'Cargá el costo para ver el precio sugerido.'],
    ['costo 0', '0', '4', '10', 'Con costo $0 no se puede calcular la ganancia ni sugerir un precio.'],
    ['sin peso', '20000', '', '10', 'Cargá el peso de la pieza para ver el precio sugerido.'],
    ['peso 0', '20000', '0', '10', 'El peso tiene que ser mayor a 0.'],
    ['merma 100', '20000', '4', '100', 'La merma tiene que ser menor a 100%.'],
    ['costo con miles', '20.000', '4', '10', 'Usá solo números, con coma para los decimales y sin separar los miles.'],
    ['negativo', '-5', '4', '10', 'No puede ser negativo.'],
  ])('%s', async (_n, costo, peso, merma, mensaje) => {
    const { elegir, escribir } = await abrir()
    await elegir('Fiambres', 'pesable')
    await escribir(PCT_MENOR, '60')
    // Los datos que habilitan el pedido van al final, para que no salga con un estado intermedio.
    await escribir(MERMA, merma)
    await escribir(PESO, peso)
    await escribir(COSTO_P, costo)
    expect(screen.getByRole('dialog')).toHaveTextContent(mensaje)
    expect(usar()).toBeDisabled()
    await act(() => new Promise((r) => setTimeout(r, 500)))
    expect(previewPrice).not.toHaveBeenCalled()
    expect(texto()).not.toMatch(/NaN|Infinity/)
  })
})

describe('preview: respuesta vieja, error y reintento', () => {
  it('descarta la respuesta de datos viejos aunque llegue después, y mientras muestra "Calculando…"', async () => {
    const pendientes: { req: Parameters<typeof previewPrice>[0]; ok: (v: PricePreview) => void }[] = []
    vi.mocked(previewPrice).mockImplementation((req) => new Promise((ok) => pendientes.push({ req, ok })))
    const { elegir, escribir } = await abrir()
    await elegir('Panificados', 'unitario')
    await escribir(COSTO_U, '900')
    await escribir(PCT, '30')
    await waitFor(() => expect(pendientes).toHaveLength(1), espera)
    await escribir(COSTO_U, '1000')
    await waitFor(() => expect(pendientes).toHaveLength(2), espera)
    expect(screen.getByText('Calculando…')).toBeInTheDocument()
    expect(usar()).toBeDisabled()
    await act(async () => pendientes[1]!.ok(previewSimulado(pendientes[1]!.req)))
    await act(async () => pendientes[0]!.ok(previewSimulado(pendientes[0]!.req)))
    expect(texto()).toContain(`Cada unidad${pesos(1300)}`)
    expect(texto()).not.toContain(pesos(1170))
  })

  it('con error muestra el mensaje y "Reintentar" vuelve a pedir; se puede guardar igual', async () => {
    vi.mocked(previewPrice).mockRejectedValueOnce(new Error('caído'))
    const { user, elegir, escribir } = await abrir()
    await elegir('Panificados', 'unitario')
    await escribir(COSTO_U, '900')
    await escribir(PCT, '30')
    await screen.findByRole('alert', undefined, espera)
    expect(usar()).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Guardar producto' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(usar()).toBeEnabled(), espera)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(previewPrice).toHaveBeenCalledTimes(2)
  })
})

describe('avisos (ninguno bloquea)', () => {
  it('subir el costo en edición: "Ganás menos", precio intacto y se puede guardar', async () => {
    const { user, escribir } = await abrir(pan())
    await escribir(COSTO_P, '26000')
    await screen.findByText('Ganás menos: antes 30%, ahora 25%.', undefined, espera)
    expect(input('Precio de venta por kilo')).toHaveValue('3250')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(vi.mocked(editProduct).mock.calls[0]![1]).toMatchObject({ precio: '3250', precio_costo: '26000' })
  })

  it('al sumar stock con otro costo (mismo peso): avisa, no cambia el precio y deja sumar', async () => {
    vi.mocked(suggestProducts).mockResolvedValueOnce({ items: [pan()] })
    const { user, escribir } = await abrir()
    await user.type(input('Nombre del producto'), 'Pan')
    await user.click(await screen.findByRole('option', { name: /stock 10/ }, espera))
    await escribir(COSTO_P, '26000')
    await screen.findByText('Ganás menos: antes 30%, ahora 25%.', undefined, espera)
    expect(input('Precio de venta por kilo')).toHaveValue('3250')
    await user.click(screen.getByRole('button', { name: 'Sumar stock' }))
    expect(vi.mocked(loadProduct).mock.calls[0]![0]).toMatchObject({ precio: '3250', precio_costo: '26000' })
  })

  it('costo por encima del precio: "perdés" sin bloquear', async () => {
    const { escribir } = await abrir(pan())
    await escribir(COSTO_P, '50000')
    await screen.findByText(/^Con tu precio perdés 35%/, undefined, espera)
    expect(screen.getByRole('dialog')).toHaveTextContent('Podés guardar igual.')
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled()
  })

  it('cambio de tipo en un producto existente', async () => {
    const { user } = await abrir(pan())
    await user.selectOptions(screen.getByLabelText(/^Tipo/, { selector: 'select' }), 'unitario')
    expect(screen.getByText(/Cambiaste a unitario/).closest('[role="status"]')).not.toBeNull()
    expect(input('Precio de venta')).toHaveValue('')
    expect(input(COSTO_U)).toHaveValue('25000')
    expect(editProduct).not.toHaveBeenCalled()
    // Al volver al tipo guardado, vuelve su precio.
    await user.selectOptions(screen.getByLabelText(/^Tipo/, { selector: 'select' }), 'pesable')
    expect(input('Precio de venta por kilo')).toHaveValue('3250')
  })

  it('alta precargada sin categoría: avisa el precio ya cargado', () => {
    render(<ProductFormModal inicial={{ datos: { precio: '1170', precio_costo: '900' }, margen: '30' }} onClose={vi.fn()} />)
    expect(screen.getByText(/Elegí una categoría para ver el precio de venta \(\$\s1\.170,00 ya cargado\)\./)).toBeInTheDocument()
  })

  it('pesable con costo y sin peso', async () => {
    const { escribir } = await abrir(pan({ peso_pieza_kg: null }))
    expect(screen.getByText(/le falta el peso de la pieza/)).toBeInTheDocument()
    await escribir(PESO, '10')
    expect(screen.queryByText(/le falta el peso de la pieza/)).not.toBeInTheDocument()
  })

  it('% desde 250 g mayor que el de menos de 250 g', async () => {
    const { escribir } = await abrir(jamon())
    await escribir(PCT_DESDE, '70')
    expect(screen.getByText(/El % llevando 250 g o más es mayor/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled()
  })

  it('producto sin costo: lo dice y no muestra ganancia', async () => {
    await abrir(pan({ precio_costo: null }))
    expect(screen.getByRole('dialog')).toHaveTextContent('Este producto está sin costo, así que no hay precio sugerido.')
    expect(texto()).not.toMatch(/ganás|perdés/)
  })
})

describe('payload por modalidad', () => {
  const PIEZA = ['peso_pieza_kg', 'merma_pct', 'margen_kg_pct', 'margen_menor_250_pct', 'margen_desde_250_pct']
  const enviado = () => vi.mocked(loadProduct).mock.calls[0]![0] as unknown as Record<string, unknown>
  const piezasEnviadas = () => PIEZA.filter((c) => enviado()[c] !== undefined && enviado()[c] !== '')

  it.each([
    ['Panificados', 'unitario', [] as string[]],
    ['Panificados', 'pesable', ['peso_pieza_kg', 'merma_pct', 'margen_kg_pct']],
    ['Fiambres', 'pesable', ['peso_pieza_kg', 'merma_pct', 'margen_menor_250_pct', 'margen_desde_250_pct']],
  ] as const)('alta %s %s: solo sus datos de pieza, aunque se hayan escrito otros', async (categoria, tipo, esperados) => {
    const { user, elegir, escribir } = await abrir()
    // Se llenan los cinco pasando por fiambre y por kilo, y después se elige la modalidad final.
    await elegir('Fiambres', 'pesable')
    await escribir(PESO, '4')
    await escribir(MERMA, '10')
    await escribir(PCT_MENOR, '60')
    await escribir(PCT_DESDE, '30')
    await elegir('Panificados', 'pesable')
    await escribir(PCT, '40')
    await elegir(categoria, tipo)
    await user.click(screen.getByRole('button', { name: 'Guardar producto' }))
    expect(piezasEnviadas()).toEqual(esperados)
    expect(enviado()).not.toHaveProperty('margen_pct')
  })

  it('edición: un dato borrado va como null y el % de unitarios no viaja', async () => {
    const { user, escribir } = await abrir(pan({ merma_pct: 5 }))
    await escribir(MERMA, '')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    const body = vi.mocked(editProduct).mock.calls[0]![1]
    expect(body).toMatchObject({ peso_pieza_kg: '10', margen_kg_pct: '30', merma_pct: null })
    expect(body).not.toHaveProperty('margen_menor_250_pct')
    expect(body).not.toHaveProperty('margen_pct')
  })
})

describe('cierre sin guardar', () => {
  it.each([[PCT, '30'], [COSTO_U, '900']])('escribir solo "%s" pregunta antes de cerrar', async (label, valor) => {
    const { user, onClose, escribir } = await abrir()
    await escribir(label, valor)
    await user.click(screen.getByText('Cerrar', { selector: 'button' }))
    const confirmacion = screen.getByRole('dialog', { name: '¿Cerrar sin guardar?' })
    await user.click(within(confirmacion).getByRole('button', { name: 'Seguir editando' }))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('edición sin cambios cierra directo', async () => {
    const { user, onClose } = await abrir(jamon())
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onClose).toHaveBeenCalledOnce()
  })
})
