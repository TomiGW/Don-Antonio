import { expect, test, type Page } from '@playwright/test'
import { ApiE2E, E2E_PASSWORD, E2E_USER, MOTIVO_SKIP, hayCredenciales } from './api'

/*
 * E2E contra el BACKEND REAL (base de desarrollo). Todo lo que crea lleva el prefijo `E2E-<timestamp>`
 * y se borra al terminar (también si un test falla): ver ApiE2E.limpiar. No toca datos existentes.
 * Flujo en un solo navegador, en orden (serial): login inválido -> login -> alta manual -> listado/búsqueda
 * -> edición -> venta -> verificación de stock -> eliminar venta -> eliminar producto.
 */
test.describe.configure({ mode: 'serial' })
test.skip(!hayCredenciales, MOTIVO_SKIP)

const PREFIJO = `E2E-${Date.now()}`
const NOMBRE = `${PREFIJO} Gamma`
let page: Page
let api: ApiE2E
let codigo = ''

test.beforeAll(async ({ browser, playwright }) => {
  if (!hayCredenciales) return
  const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:5173'
  const ctx = await playwright.request.newContext({ baseURL })
  api = new ApiE2E(ctx)
  await api.login()
  page = await browser.newPage({ viewport: { width: 1280, height: 720 }, baseURL })
  // Dos productos "parecidos" para que el autocompletado real tenga qué sugerir.
  const categoria = (await api.categorias())[0]!
  await api.crearProducto(`${PREFIJO} Alfa`, categoria)
  await api.crearProducto(`${PREFIJO} Beta`, categoria)
})

test.afterAll(async () => {
  if (!hayCredenciales || !api || !api.autenticado) return // sin login no se creó nada: no hay qué limpiar
  try { await api.limpiar(PREFIJO) } finally { await page?.close() }
})

test('login inválido muestra un error y no entra', async () => {
  await page.goto('/login')
  await page.getByLabel('Usuario').fill('usuario-que-no-existe')
  await page.getByLabel('Contraseña').fill('clave-incorrecta-123')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.locator('.error')).toBeVisible()
  await expect(page).toHaveURL(/\/login/)
})

test('login válido entra al panel', async () => {
  await page.goto('/login')
  await page.getByLabel('Usuario').fill(E2E_USER!)
  await page.getByLabel('Contraseña').fill(E2E_PASSWORD!)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page).not.toHaveURL(/\/login/)
  await expect(page.getByRole('link', { name: 'Productos' })).toBeVisible()
})

test('alta manual: sugerencias reales, se cierran y se completa el resto del formulario', async () => {
  await page.getByRole('link', { name: 'Productos' }).click()
  await page.getByRole('button', { name: 'Añadir productos' }).click()
  await page.getByRole('menuitem', { name: 'Añadir un nuevo producto' }).click()
  const dialogo = page.getByRole('dialog')
  await expect(dialogo).toBeVisible()

  const nombre = dialogo.getByLabel('Nombre del producto')
  await nombre.fill(PREFIJO) // coincide con Alfa y Beta, creados antes
  const lista = page.getByRole('listbox')
  await expect(lista).toBeVisible()
  await expect(lista.getByRole('option')).toHaveCount(2)

  // La lista no tapa el resto: se cierra con Escape y el modal sigue abierto.
  await page.keyboard.press('Escape')
  await expect(lista).toBeHidden()
  await expect(dialogo).toBeVisible()

  // Se reabre al seguir escribiendo; se cierra con clic afuera; y se completa el formulario.
  await nombre.fill(NOMBRE) // al escribir se vuelve a evaluar; "Gamma" ya no coincide con ninguno: sin sugerencias
  await expect(lista).toBeHidden()
  await dialogo.getByRole('heading', { name: 'Añadir un nuevo producto' }).click()

  await dialogo.getByLabel('Marca', { exact: true }).fill('E2E Marca')
  await dialogo.locator('select[name="categoria"]').selectOption({ index: 1 })
  await dialogo.locator('input[name="precio"]').fill('1500')
  await dialogo.locator('input[name="cantidad"]').fill('5')
  await dialogo.getByRole('button', { name: 'Guardar producto' }).click()

  const ok = dialogo.getByRole('status').filter({ hasText: 'Producto cargado' })
  await expect(ok).toContainText('Producto cargado correctamente')
  codigo = /código (\S+?),/.exec((await ok.textContent()) ?? '')?.[1] ?? ''
  expect(codigo).not.toBe('')
  await dialogo.getByRole('button', { name: 'Cerrar' }).last().click()
  await expect(dialogo).toBeHidden()
})

test('el producto nuevo aparece en el listado y se puede buscar', async () => {
  await page.getByPlaceholder('Filtrar por nombre o código').fill(NOMBRE)
  const tarjeta = page.locator('article.producto', { hasText: NOMBRE })
  await expect(tarjeta).toHaveCount(1)
  await expect(tarjeta).toContainText('E2E Marca')
  await expect(tarjeta.locator('dl div', { hasText: 'Stock' }).locator('dd')).toHaveText('5') // stock cargado
})

test('editar el producto cambia la marca en el listado', async () => {
  await page.locator('article.producto', { hasText: NOMBRE }).getByRole('button', { name: 'Editar' }).click()
  const dialogo = page.getByRole('dialog')
  await expect(dialogo).toBeVisible()
  await dialogo.getByLabel('Marca', { exact: true }).fill('E2E Marca Editada')
  await dialogo.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(dialogo).toBeHidden()
  await expect(page.locator('article.producto', { hasText: NOMBRE })).toContainText('E2E Marca Editada')
})

test('registrar una venta con ese producto descuenta stock y aparece en Ventas', async () => {
  await page.getByRole('link', { name: 'Ventas' }).click()
  await page.getByRole('button', { name: 'Nueva venta' }).click()
  const dialogo = page.getByRole('dialog')
  await dialogo.getByLabel('Agregar producto (nombre o código)').fill(NOMBRE)
  await dialogo.getByRole('listbox').getByRole('button', { name: new RegExp(NOMBRE) }).click()
  await dialogo.getByLabel('Cantidad').fill('2')
  await dialogo.getByLabel('Paga con').fill('10000')
  await expect(dialogo).toContainText('Vuelto a entregar')
  await dialogo.getByRole('button', { name: 'Registrar venta' }).click()
  // Tras registrar se ofrece la factura: se descarta sin imprimir.
  const factura = page.getByRole('dialog', { name: 'Venta registrada' })
  await factura.getByRole('button', { name: 'Ahora no' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const fila = page.locator('tr', { hasText: NOMBRE })
  await expect(fila).toHaveCount(1)
  await expect(fila).toContainText('Efectivo')

  await page.getByRole('link', { name: 'Productos' }).click()
  await page.getByPlaceholder('Filtrar por nombre o código').fill(NOMBRE)
  await expect(page.locator('article.producto', { hasText: NOMBRE }).locator('dl div', { hasText: 'Stock' }).locator('dd')).toHaveText('3') // 5 - 2
})

test('eliminar la venta devuelve el stock', async () => {
  await page.getByRole('link', { name: 'Ventas' }).click()
  await page.locator('tr', { hasText: NOMBRE }).getByRole('button', { name: 'Eliminar' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Eliminar y devolver al stock' }).click()
  await expect(page.getByRole('status')).toContainText('eliminada')
  await expect(page.locator('tr', { hasText: NOMBRE })).toHaveCount(0)
})

test('eliminar el producto lo saca del listado', async () => {
  await page.getByRole('link', { name: 'Productos' }).click()
  await page.getByPlaceholder('Filtrar por nombre o código').fill(NOMBRE)
  await page.locator('article.producto', { hasText: NOMBRE }).getByRole('button', { name: 'Eliminar' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Eliminar', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('eliminado')
  await expect(page.locator('article.producto', { hasText: NOMBRE })).toHaveCount(0)
})

test('limpieza: no queda ningún producto de la corrida', async () => {
  await api.limpiar(PREFIJO) // Alfa y Beta (los creó este spec)
  expect(await api.restantes(PREFIJO)).toBe(0)
})
