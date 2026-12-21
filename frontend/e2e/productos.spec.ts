import { expect, test } from '@playwright/test'
import { mockApi, prod } from './helpers'

const SIN_ESPACIOS = 'X'.repeat(120)

test('textos largos sin espacios no desbordan la tarjeta de producto', async ({ page }) => {
  await mockApi(page, {
    productos: [prod(1, { nombre: SIN_ESPACIOS, marca: 'M'.repeat(80), codigo: 'C'.repeat(40), categoria: 'K'.repeat(90), descripcion: 'D'.repeat(150) })],
  })
  await page.goto('/productos')
  const tarjeta = page.locator('article.producto').first()
  await expect(tarjeta).toBeVisible()
  const r = await tarjeta.evaluate((el) => {
    const caja = el.getBoundingClientRect()
    const fuera = [...el.querySelectorAll('h3, header .apagado, .descripcion, dd')]
      .filter((n) => n.getBoundingClientRect().right > caja.right + 0.5)
      .map((n) => n.tagName + ':' + n.textContent!.slice(0, 10))
    return { scroll: el.scrollWidth, client: el.clientWidth, fuera, docScroll: document.documentElement.scrollWidth, docClient: document.documentElement.clientWidth }
  })
  expect(r.fuera).toEqual([])
  expect(r.scroll).toBeLessThanOrEqual(r.client)
  expect(r.docScroll).toBeLessThanOrEqual(r.docClient) // sin scroll horizontal de página
})

test('con la API de productos caída se ve el error con "Reintentar" y no el mensaje de lista vacía', async ({ page }) => {
  await mockApi(page)
  await page.route('**/api/v1/products?**', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'X', message: 'Servidor caído (simulado).' } }) }))
  await page.route('**/api/v1/products', (route) => route.request().method() === 'GET' ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'X', message: 'Servidor caído (simulado).' } }) }) : route.fallback())
  await page.goto('/productos')
  await expect(page.getByRole('alert')).toContainText('Servidor caído (simulado).')
  await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible()
  await expect(page.getByText(/todavía no hay productos/i)).toHaveCount(0)
})
