import { expect, test, type Locator, type Page } from '@playwright/test'
import { ApiE2E, E2E_PASSWORD, E2E_USER, MOTIVO_SKIP, hayCredenciales } from './api'

/*
 * Calculadora contra el backend real. Solo corre contra un servidor descartable indicado en E2E_BASE_URL
 * (ver servidor-memoria.ts). Cada test crea sus propios datos y falla si la API rechaza algún pedido.
 */
const BASE_URL = process.env.E2E_BASE_URL
test.use({ baseURL: BASE_URL })
test.skip(!hayCredenciales || !BASE_URL || BASE_URL.includes(':5173'), `${MOTIVO_SKIP} Además, E2E_BASE_URL (servidor descartable).`)

const PREFIJO = `E2E-${Date.now()}`
let api: ApiE2E
let token = ''
let rechazos: string[] = []

interface Prod {
  codigo: string; nombre: string; tipo: string; categoria: string
  precio: number | null; precio_100g: number | null; precio_250g: number | null; precio_costo: number | null; stock: number
  peso_pieza_kg: number | null; merma_pct: number | null; margen_kg_pct: number | null
  margen_menor_250_pct: number | null; margen_desde_250_pct: number | null
}

const buscar = async (nombre: string) =>
  (await api.get<{ items: Prod[] }>(`/products?q=${encodeURIComponent(nombre)}`)).items.find((p) => p.nombre === nombre)!

test.beforeAll(async ({ playwright }) => {
  if (!hayCredenciales || !BASE_URL) return
  const ctx = await playwright.request.newContext({ baseURL: BASE_URL })
  api = new ApiE2E(ctx)
  await api.login()
  const r = await ctx.post('/api/v1/auth/login', { data: { username: E2E_USER, password: E2E_PASSWORD } })
  token = ((await r.json()) as { accessToken: string }).accessToken
})

test.beforeEach(async ({ page }) => {
  rechazos = []
  page.on('response', async (r) => {
    if (r.url().includes('/api/') && r.status() >= 400 && !r.url().includes('/auth/')) {
      rechazos.push(`${r.request().method()} ${r.url()} ${r.status()} ${r.request().postData()} -> ${await r.text().catch(() => '')}`)
    }
  })
  await page.goto('/login')
  await page.getByLabel('Usuario').fill(E2E_USER!)
  await page.getByLabel('Contraseña').fill(E2E_PASSWORD!)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('link', { name: 'Productos' })).toBeVisible()
})

test.afterEach(() => { expect(rechazos, 'pedidos rechazados por la API').toEqual([]) })
test.afterAll(async () => { if (api?.autenticado) await api.limpiar(PREFIJO) })

/** Alta directa por API, para preparar datos. */
async function sembrar(page: Page, data: Record<string, unknown>) {
  const r = await page.request.post('/api/v1/products', {
    headers: { authorization: `Bearer ${token}` }, data: { marca: 'E2E', cantidad: '3', ...data },
  })
  expect(r.ok(), await r.text()).toBeTruthy()
}
const fiambre = (nombre: string) => ({
  nombre, categoria: 'Fiambres', tipo: 'pesable', precio_100g: '800', precio_250g: '650', precio_costo: '20000',
  peso_pieza_kg: '4', margen_menor_250_pct: '60', margen_desde_250_pct: '30', margen_kg_pct: '45',
})

async function abrirAlta(page: Page) {
  await page.getByRole('link', { name: 'Productos' }).click()
  await page.getByRole('button', { name: 'Añadir productos' }).click()
  await page.getByRole('menuitem', { name: 'Añadir un nuevo producto' }).click()
  return page.getByRole('dialog')
}
const campo = (donde: Locator, name: string) => donde.locator(`[name="${name}"]`)
async function llenar(donde: Locator, valores: Record<string, string>) {
  for (const [name, valor] of Object.entries(valores)) await campo(donde, name).fill(valor)
}
async function datosGenerales(d: Locator, nombre: string, categoria: string, tipo: string) {
  await llenar(d, { nombre, marca: 'E2E' })
  await campo(d, 'categoria').selectOption(categoria)
  await campo(d, 'tipo').selectOption(tipo)
}
const usar = (donde: Locator) => donde.getByRole('button', { name: 'Usar el calculado' }).click()
async function guardarAlta(d: Locator, boton = 'Guardar producto') {
  await d.getByRole('button', { name: boton }).click()
  await expect(d.locator('.exito')).toContainText('correctamente')
}

test('alta unitaria con centavos: calculado y persistido', async ({ page }) => {
  const nombre = `${PREFIJO} Unit`
  const d = await abrirAlta(page)
  await datosGenerales(d, nombre, 'Bebidas', 'unitario')
  await llenar(d, { precio_costo: '900,50', margen_pct: '30', cantidad: '5' })
  await expect(campo(d, 'precio')).toHaveValue('') // nada se completa solo
  await usar(d)
  await expect(campo(d, 'precio')).toHaveValue('1170,65')
  await guardarAlta(d)
  expect(await buscar(nombre)).toMatchObject({ precio: 1170.65, precio_costo: 900.5, stock: 5, peso_pieza_kg: null, margen_kg_pct: null })
})

test('alta pesable por kilo', async ({ page }) => {
  const nombre = `${PREFIJO} Pan`
  const d = await abrirAlta(page)
  await datosGenerales(d, nombre, 'Pastas', 'pesable')
  await llenar(d, { precio_costo: '25000', peso_pieza_kg: '10,000', margen_kg_pct: '30', cantidad: '1' })
  await usar(d)
  await guardarAlta(d)
  expect(await buscar(nombre)).toMatchObject({ precio: 3250, precio_100g: null, peso_pieza_kg: 10, merma_pct: null, margen_kg_pct: 30 })
})

test('alta fiambre con merma, y sin costo con "-"', async ({ page }) => {
  const nombre = `${PREFIJO} Jamon`
  const d = await abrirAlta(page)
  await datosGenerales(d, nombre, 'Fiambres', 'pesable')
  await llenar(d, { precio_costo: '20000', peso_pieza_kg: '4', merma_pct: '10', margen_menor_250_pct: '60', margen_desde_250_pct: '30', cantidad: '2' })
  await usar(d)
  await guardarAlta(d)
  expect(await buscar(nombre)).toMatchObject({
    precio: null, precio_100g: 888.89, precio_250g: 722.22, precio_costo: 20000, peso_pieza_kg: 4, merma_pct: 10,
    margen_menor_250_pct: 60, margen_desde_250_pct: 30,
  })

  const sinCosto = `${PREFIJO} SinCosto`
  await datosGenerales(d, sinCosto, 'Fiambres', 'pesable')
  await llenar(d, { precio_costo: '-', precio_100g: '500', precio_250g: '450', cantidad: '0' })
  await guardarAlta(d)
  expect(await buscar(sinCosto)).toMatchObject({ precio_costo: null, precio_100g: 500, peso_pieza_kg: null })
})

test('producto suelto -> alta precargada se acepta', async ({ page }) => {
  await page.getByRole('link', { name: 'Calculadora' }).click()
  await page.getByRole('button', { name: 'Producto suelto' }).click()
  await page.getByRole('button', { name: 'Fiambre', exact: true }).click()
  const datos = page.getByRole('region', { name: 'Datos' })
  await llenar(datos, { precio_costo: '20000', peso_pieza_kg: '4', margen_menor_250_pct: '60', margen_desde_250_pct: '30' })
  await usar(page.locator('main'))
  const d = page.getByRole('dialog')
  const nombre = `${PREFIJO} Suelto`
  await llenar(d, { nombre, marca: 'E2E', cantidad: '1' })
  await guardarAlta(d)
  expect(await buscar(nombre)).toMatchObject({ categoria: 'Fiambres', precio_100g: 800, precio_250g: 650, margen_menor_250_pct: 60 })
})

test('sumar stock con otro costo: no cambia precios, avisa y conserva datos de pieza', async ({ page }) => {
  const nombre = `${PREFIJO} Suma`
  await sembrar(page, fiambre(nombre))
  const d = await abrirAlta(page)
  await campo(d, 'nombre').fill(nombre)
  await page.getByRole('listbox').getByText(nombre).click()
  await llenar(d, { precio_costo: '24000', cantidad: '2' })
  await expect(d).toContainText('100 g: ganás menos: antes 60%, ahora 33,3%.')
  await expect(d).toContainText('Desde 250 g: ganás menos: antes 30%, ahora 8,3%.')
  await expect(campo(d, 'precio_100g')).toHaveValue('800')
  await guardarAlta(d, 'Sumar stock')
  expect(await buscar(nombre)).toMatchObject({
    stock: 5, precio_costo: 24000, precio_100g: 800, precio_250g: 650, peso_pieza_kg: 4,
    margen_menor_250_pct: 60, margen_desde_250_pct: 30, margen_kg_pct: 45,
  })
})

test('edición: borrar datos manda null, "-" borra el costo y pasar a unitario limpia la pieza', async ({ page }) => {
  const nombre = `${PREFIJO} Edit`
  await sembrar(page, { ...fiambre(nombre), merma_pct: '10' })
  await page.getByRole('link', { name: 'Productos' }).click()
  await page.getByPlaceholder('Filtrar por nombre o código').fill(nombre)
  const editar = () => page.locator('article.producto', { hasText: nombre }).getByRole('button', { name: 'Editar' }).click()
  const d = page.getByRole('dialog')
  const guardar = async () => { await d.getByRole('button', { name: 'Guardar cambios' }).click(); await expect(d).toBeHidden() }

  await editar()
  await llenar(d, { merma_pct: '', margen_menor_250_pct: '' })
  await guardar()
  expect(await buscar(nombre)).toMatchObject({ merma_pct: null, margen_menor_250_pct: null, margen_desde_250_pct: 30, margen_kg_pct: 45, precio_100g: 800 })

  await editar()
  await llenar(d, { precio_costo: '' }) // vacío conserva
  await guardar()
  expect((await buscar(nombre)).precio_costo).toBe(20000)

  await editar()
  await llenar(d, { precio_costo: '-' })
  await guardar()
  expect(await buscar(nombre)).toMatchObject({ precio_costo: null, precio_100g: 800 })

  await editar()
  await campo(d, 'tipo').selectOption('unitario')
  await llenar(d, { precio: '1500,25' })
  await guardar()
  expect(await buscar(nombre)).toMatchObject({
    tipo: 'unitario', precio: 1500.25, precio_100g: null, peso_pieza_kg: null, margen_kg_pct: null, margen_desde_250_pct: null, stock: 3,
  })
})

test('panel: la confirmación guarda lo mostrado, sin tocar stock', async ({ page }) => {
  const nombre = `${PREFIJO} Panel`
  await sembrar(page, fiambre(nombre))
  await page.getByRole('link', { name: 'Calculadora' }).click()
  await page.getByLabel('Nombre o código').fill(nombre)
  await page.getByRole('listbox').getByText(nombre).click()
  const datos = page.getByRole('region', { name: 'Datos' })
  await llenar(datos, { merma_pct: '10', precio_costo: '20000,50' })
  await expect(page.locator('main')).toContainText('888,91')
  expect(await buscar(nombre)).toMatchObject({ precio_100g: 800, precio_costo: 20000, merma_pct: null })
  await usar(page.locator('main'))
  const d = page.getByRole('dialog')
  await expect(d).toContainText('888,91')
  await d.getByRole('button', { name: 'Sí, guardar' }).click()
  await expect(d).toBeHidden()
  expect(await buscar(nombre)).toMatchObject({
    precio_100g: 888.91, precio_250g: 722.24, precio_costo: 20000.5, merma_pct: 10, peso_pieza_kg: 4, margen_kg_pct: 45, stock: 3,
  })
})

test('venta: el total cobrado es el mostrado (249 g, 250 g, por kilo y unitario con centavos)', async ({ page }) => {
  const a = `${PREFIJO} VentaA`, b = `${PREFIJO} VentaB`, k = `${PREFIJO} VentaKilo`, u = `${PREFIJO} VentaUnit`
  await sembrar(page, { ...fiambre(a), precio_100g: '888,89', precio_250g: '722,22' })
  await sembrar(page, { ...fiambre(b), precio_100g: '888,89', precio_250g: '722,22' })
  await sembrar(page, { nombre: k, categoria: 'Pastas', tipo: 'pesable', precio: '3249,99' })
  await sembrar(page, { nombre: u, categoria: 'Bebidas', tipo: 'unitario', precio: '1170,65' })
  await page.getByRole('link', { name: 'Ventas' }).click()
  await page.getByRole('button', { name: 'Nueva venta' }).click()
  const d = page.getByRole('dialog')
  for (const [nombre, cantidad] of [[a, '249'], [b, '250'], [k, '333'], [u, '3']] as const) {
    await d.getByLabel('Agregar producto (nombre o código)').fill(nombre)
    await d.getByRole('listbox').getByText(nombre).click()
    await d.locator('.carrito li', { hasText: nombre }).locator('input').fill(cantidad)
  }
  // 2213,34 + 1805,55 + 1082,25 + 3511,95
  await expect(d.locator('.carrito-total strong')).toHaveText(/8\.613,09/)
  await d.getByLabel('Paga con').fill('8613,09')
  await d.getByRole('button', { name: 'Registrar venta' }).click()
  await expect(d).toBeHidden()
  const ventas = await api.get<{ items: { total: number; items: { codigo: string }[] }[] }>('/sales?limit=10')
  const codigo = (await buscar(a)).codigo
  expect(ventas.items.find((v) => v.items.some((i) => i.codigo === codigo))!.total).toBe(8613.09)
})
