import { expect, test, type Page } from '@playwright/test'
import { mockApi, prod } from './helpers'

// Viewport bajo para forzar scroll dentro de los modales.
test.use({ viewport: { width: 1280, height: 600 } })

const muchos = Array.from({ length: 10 }, (_, i) => prod(i + 1))

async function abrirAlta(page: Page) {
  await page.goto('/productos')
  await page.getByRole('button', { name: 'Añadir productos' }).click()
  await page.getByRole('menuitem', { name: 'Añadir un nuevo producto' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
}

test.describe('Sugerencias de nombre en el alta de producto', () => {
  test.beforeEach(async ({ page }) => { await mockApi(page, { sugeridos: muchos }) })

  test('la lista tiene alto máximo con scroll y se puede cerrar con Escape sin cerrar el modal', async ({ page }) => {
    await abrirAlta(page)
    await page.getByLabel('Nombre del producto').fill('queso')
    const lista = page.getByRole('listbox')
    await expect(lista).toBeVisible()
    const m = await lista.evaluate((el) => ({ alto: el.clientHeight, scroll: el.scrollHeight, ov: getComputedStyle(el).overflowY, max: getComputedStyle(el).maxHeight }))
    expect(m.max).toBe('220px')
    expect(m.ov).toBe('auto')
    expect(m.alto).toBeLessThanOrEqual(222)
    expect(m.scroll).toBeGreaterThan(m.alto) // 10 opciones no caben: hay scroll interno

    await page.keyboard.press('Escape')
    await expect(lista).toBeHidden()
    await expect(page.getByRole('dialog')).toBeVisible()
    // Con datos escritos, el segundo Escape pregunta antes de cerrar.
    await page.keyboard.press('Escape')
    const confirmacion = page.getByRole('dialog', { name: '¿Cerrar sin guardar?' })
    await expect(confirmacion).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(confirmacion).toBeHidden()
    await expect(page.getByLabel('Nombre del producto')).toHaveValue('queso')
    // El foco vuelve al campo y la lista se reabre: el primer Escape la cierra y el segundo pregunta.
    await expect(lista).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(lista).toBeHidden()
    await page.keyboard.press('Escape')
    await confirmacion.getByRole('button', { name: 'Cerrar sin guardar' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('al cerrar la lista los campos de abajo quedan accesibles', async ({ page }) => {
    await abrirAlta(page)
    const nombre = page.getByLabel('Nombre del producto')
    await nombre.fill('queso')
    await expect(page.getByRole('listbox')).toBeVisible()
    // Clic afuera (título del modal) cierra la lista.
    await page.getByRole('heading', { name: 'Añadir un nuevo producto' }).click()
    await expect(page.getByRole('listbox')).toBeHidden()
    await page.getByLabel('Marca', { exact: true }).fill('Marca Demo')
    await expect(page.getByLabel('Marca', { exact: true })).toHaveValue('Marca Demo')
    await expect(page.getByRole('listbox')).toBeHidden()
  })

  test('la lista no tapa el campo Marca al escribir si se vuelve a cerrar con Escape', async ({ page }) => {
    await abrirAlta(page)
    await page.getByLabel('Nombre del producto').fill('que')
    await expect(page.getByRole('listbox')).toBeVisible()
    await page.keyboard.press('Escape')
    const marca = page.getByLabel('Marca', { exact: true })
    const caja = (await marca.boundingBox())!
    // Con la lista cerrada, el punto central de Marca recibe el clic (no hay nada encima).
    const tapado = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.sugerencias') !== null, { x: caja.x + 10, y: caja.y + 10 })
    expect(tapado).toBe(false)
  })
})

test.describe('Pie fijo del modal (modal-pie)', () => {
  test('los botones siguen visibles sin hacer scroll aunque el formulario sea más alto que la pantalla', async ({ page }) => {
    await mockApi(page)
    await abrirAlta(page)
    const modal = page.getByRole('dialog')
    const h = await modal.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }))
    expect(h.scroll).toBeGreaterThan(h.client) // el formulario necesita scroll en 600 px de alto
    const guardar = page.getByRole('button', { name: 'Guardar producto' })
    await expect(guardar).toBeInViewport({ ratio: 1 })
    // Y sigue visible tras desplazar el contenido hacia abajo y volver arriba.
    await modal.evaluate((el) => { el.scrollTop = el.scrollHeight })
    await expect(guardar).toBeInViewport({ ratio: 1 })
    await modal.evaluate((el) => { el.scrollTop = 0 })
    await expect(guardar).toBeInViewport({ ratio: 1 })
  })

  test('el mensaje de error al guardar queda visible junto a los botones', async ({ page }) => {
    await mockApi(page, { loadError: true })
    await abrirAlta(page)
    await page.getByRole('button', { name: 'Guardar producto' }).click()
    const alerta = page.getByRole('alert')
    await expect(alerta).toContainText('Revisá los datos del producto.')
    await expect(alerta).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('button', { name: 'Guardar producto' })).toBeInViewport({ ratio: 1 })
  })

  test('el mensaje de éxito queda visible junto a los botones', async ({ page }) => {
    await mockApi(page)
    await abrirAlta(page)
    await page.getByRole('button', { name: 'Guardar producto' }).click()
    const ok = page.getByRole('status').filter({ hasText: 'Producto cargado' })
    await expect(ok).toContainText('Producto cargado correctamente')
    await expect(ok).toBeInViewport({ ratio: 1 })
  })
})
