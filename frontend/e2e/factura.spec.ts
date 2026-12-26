import { expect, test, type Page } from '@playwright/test'
import { mockApi } from './helpers'

const venta = {
  id: 'V-000123', fecha: '2026-12-26T14:42:00Z', productos: {}, precios: {},
  items: [{ codigo: '1001', nombre: 'Aceite de oliva extra virgen prensado en frío 500 ml', tipo: 'unitario', cantidad: 2, precio_unitario: 9850, subtotal: 19700 }],
  total: 19700, forma_pago: 'efectivo', pago_cliente: 20000, vuelto: 300,
}
// Comprobante largo (muchos ítems): 576 x 2400 puntos.
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 576 2400" width="576" height="2400"><rect width="576" height="2400" fill="#fff"/><text x="16" y="40" font-size="30">Don Antonio</text></svg>'
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) })

async function preparar(page: Page) {
  await mockApi(page)
  await page.route('**/api/v1/sales?*', (r) => r.fulfill(json({ items: [venta], total: 1 })))
  await page.route('**/api/v1/sales/V-000123/receipt', (r) => (r.request().method() === 'GET'
    ? r.fulfill(json({ svg }))
    : r.fulfill(json({ error: { code: 'PRINTER_ERROR', message: 'x' } }, 502))))
}

for (const [ancho, alto] of [[1280, 720], [360, 640]] as const) {
  test.describe(`factura en ${ancho}x${alto}`, () => {
    test.use({ viewport: { width: ancho, height: alto } })

    test('con comprobante largo y error de impresora los botones siguen a la vista', async ({ page }, info) => {
      await preparar(page)
      await page.goto('/ventas')
      await page.getByRole('button', { name: 'Imprimir factura de V-000123' }).click()
      const dialogo = page.getByRole('dialog')
      await expect(dialogo.getByRole('img')).toBeVisible()
      await dialogo.getByRole('button', { name: 'Imprimir factura' }).click()
      await expect(dialogo.getByRole('alert')).toContainText('No se pudo imprimir')
      await expect(dialogo.getByRole('button', { name: 'Reintentar' })).toBeInViewport({ ratio: 1 })
      expect(await dialogo.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
      // Alto de vista previa que queda libre por encima del pie fijo.
      const libre = await dialogo.evaluate((el) => el.querySelector('.modal-pie')!.getBoundingClientRect().top - el.querySelector('.factura-preview')!.getBoundingClientRect().top)
      info.annotations.push({ type: 'vista previa visible (px)', description: String(Math.round(libre)) })
      console.log(`${ancho}x${alto}: vista previa visible ${Math.round(libre)}px`)
      await page.screenshot({ path: info.outputPath('factura.png') })
    })
  })
}
