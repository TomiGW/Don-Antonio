import { expect, test } from '@playwright/test'
import { mockApi, prod } from './helpers'

const interruptor = { name: 'Modo noche' }

test('arranca en claro, y el modo noche elegido se conserva al recargar', async ({ page }) => {
  await mockApi(page)
  await page.goto('/productos')
  const html = page.locator('html')
  await expect(page.getByRole('switch', interruptor)).toHaveAttribute('aria-checked', 'false')
  await expect(html).not.toHaveAttribute('data-tema', 'oscuro')

  await page.getByRole('switch', interruptor).click()
  await page.reload()
  await expect(html).toHaveAttribute('data-tema', 'oscuro')
  await expect(page.getByRole('switch', interruptor)).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('meta[name=theme-color]')).toHaveAttribute('content', '#10201A')
})

test('en el login la luna va a la izquierda de "Ingresar" y entre los dos ocupan el ancho de los campos', async ({ page }) => {
  await mockApi(page)
  await page.route('**/api/v1/auth/refresh', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: '{}' }))
  await page.goto('/')
  await page.getByRole('button', { name: 'Ingresar' }).waitFor()
  await page.evaluate(() => document.fonts.ready) // la fuente web cambia las medidas al cargar
  const campo = (await page.locator('input[name=usuario]').boundingBox())!
  const luna = (await page.getByRole('switch', interruptor).boundingBox())!
  const ingresar = (await page.getByRole('button', { name: 'Ingresar' }).boundingBox())!
  expect(luna.y).toBe(ingresar.y)
  expect(luna.x).toBeCloseTo(campo.x, 0)
  expect(luna.x + luna.width).toBeLessThan(ingresar.x)
  expect(ingresar.x + ingresar.width).toBeCloseTo(campo.x + campo.width, 0)
})

test('en modo noche la vista previa de la etiqueta sigue sobre fondo blanco', async ({ page }) => {
  await mockApi(page, { sugeridos: [prod(1)] })
  await page.route('**/api/v1/labels/preview', (r) => r.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ codigo: '1001', nombre: 'Queso cremoso 1', tipo: 'unitario', peso_g: null, precio: 1500, precio_kg: null, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="324" height="258"/>' }),
  }))
  await page.goto('/productos')
  await page.getByRole('switch', interruptor).click()
  await page.getByRole('button', { name: 'Añadir productos' }).click()
  await page.getByRole('menuitem', { name: 'Generar una nueva etiqueta' }).click()
  await page.getByRole('textbox', { name: 'Código del producto (opcional)' }).fill('1001')
  await expect(page.locator('.etiqueta-preview img')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
})
