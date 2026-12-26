import { expect, test, type Page } from '@playwright/test'
import { mockApi, prod } from './helpers'

const JAMON = prod(1, {
  nombre: 'Jamón cocido natural feteado especial de la casa', categoria: 'Fiambres', tipo: 'pesable', precio: null,
  precio_100g: 800, precio_250g: 650, precio_costo: 20000, peso_pieza_kg: 4, merma_pct: 10, margen_menor_250_pct: 60, margen_desde_250_pct: 30,
})

/** Registra las escrituras de productos (no el preview, que no escribe). */
function escrituras(page: Page) {
  const lista: { method: string; body: unknown }[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (path.startsWith('/api/v1/products') && !path.endsWith('price-preview') && r.method() !== 'GET') {
      lista.push({ method: r.method(), body: r.postDataJSON() })
    }
  })
  return lista
}

async function elegirJamon(page: Page) {
  await page.getByLabel('Nombre o código').fill('jam')
  await page.getByRole('option', { name: /Jamón/ }).click()
}

const desborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

test('desde el menú: elegir un fiambre, confirmar y guardar solo los precios', async ({ page }) => {
  await mockApi(page, { productos: [JAMON], sugeridos: [JAMON] })
  const hechas = escrituras(page)
  await page.goto('/productos')
  await page.getByRole('link', { name: 'Calculadora' }).click()
  await elegirJamon(page)
  await page.getByRole('button', { name: 'Usar el calculado' }).click()
  const confirmacion = page.getByRole('dialog', { name: '¿Usar el precio calculado?' })
  await expect(confirmacion.getByRole('row')).toHaveCount(3)
  await confirmacion.getByRole('button', { name: 'Cancelar' }).click()
  expect(hechas).toEqual([])
  await page.getByRole('button', { name: 'Usar el calculado' }).click()
  await confirmacion.getByRole('button', { name: 'Sí, guardar' }).click()
  await expect(page.getByText(/Listo: se guardaron/)).toBeVisible()
  expect(hechas).toEqual([{ method: 'PATCH', body: { precio_100g: '888,89', precio_250g: '722,22' } }])
})

test('producto suelto: abre el alta precargada y recién "Guardar" escribe', async ({ page }) => {
  await mockApi(page)
  const hechas = escrituras(page)
  await page.goto('/calculadora')
  await page.getByRole('button', { name: 'Producto suelto' }).click()
  await page.getByLabel('Costo por unidad').fill('900')
  await page.getByLabel('% de ganancia sobre el costo').fill('30')
  await page.getByRole('button', { name: 'Usar el calculado' }).click()
  const alta = page.getByRole('dialog', { name: 'Añadir un nuevo producto' })
  await alta.getByLabel('Nombre del producto').fill('Alfajor')
  await alta.getByLabel('Marca').fill('Demo')
  await alta.getByLabel('Categoría', { exact: true }).selectOption('Lacteos')
  await expect(alta.getByLabel('Precio de venta')).toHaveValue('1170')
  await alta.getByLabel('Cantidad ingresada').fill('5')
  expect(hechas).toEqual([])
  await alta.getByRole('button', { name: 'Guardar producto' }).click()
  await expect(alta.getByText(/Producto cargado correctamente/)).toBeVisible()
  expect(hechas).toHaveLength(1)
  expect(hechas[0]!.body).toMatchObject({ precio: '1170', precio_costo: '900' })
  expect(hechas[0]!.body).not.toHaveProperty('margen_pct')
})

for (const tema of ['claro', 'oscuro'] as const) {
  test.describe(`celular 375 px, modo ${tema}`, () => {
    test.use({ viewport: { width: 375, height: 740 } })

    test('panel, confirmación y alta sin desbordes ni controles tapados', async ({ page }, info) => {
      await mockApi(page, { productos: [JAMON], sugeridos: [JAMON] })
      const foto = (nombre: string, completa = false) =>
        page.screenshot({ path: info.outputPath(`${nombre}-${tema}.png`), fullPage: completa })
      await page.goto('/calculadora')
      if (tema === 'oscuro') {
        await page.getByRole('switch', { name: 'Modo noche' }).click()
        await expect(page.locator('html')).toHaveAttribute('data-tema', 'oscuro')
      }
      await foto('1-vacio')
      await elegirJamon(page)
      const barra = page.getByRole('button', { name: /Sugerido · ver detalle/ })
      await expect(barra).toBeVisible()
      await foto('2-elegido')
      await foto('2b-elegido-completo', true)
      expect(await desborde(page)).toBeLessThanOrEqual(0)

      // La barra fija no se pisa con el "+" ni con el menú inferior.
      const caja = (await barra.boundingBox())!
      const mas = (await page.locator('.fab').boundingBox())!
      const menu = (await page.getByRole('link', { name: 'Calculadora' }).boundingBox())!
      expect(caja.x + caja.width).toBeLessThanOrEqual(mas.x)
      expect(caja.y + caja.height).toBeLessThanOrEqual(menu.y)

      await barra.click()
      await page.waitForTimeout(600) // desplazamiento suave
      await foto('3-resultado')
      await page.getByRole('button', { name: 'Usar el calculado' }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await foto('4-confirmacion')
      const tabla = page.locator('.calc-confirmar .tabla-wrap')
      expect(await tabla.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
      await page.getByRole('button', { name: 'Cancelar' }).click()

      await page.getByRole('button', { name: 'Producto suelto' }).click()
      await page.getByRole('button', { name: 'Fiambre' }).click()
      await page.getByRole('textbox', { name: 'Costo de la pieza entera' }).fill('20000')
      await page.getByRole('textbox', { name: 'Peso de la pieza, en kg' }).fill('4')
      await page.getByRole('textbox', { name: '% de ganancia: menos de 250 g' }).fill('60')
      await page.getByRole('textbox', { name: '% de ganancia: llevando 250 g o más' }).fill('30')
      await page.getByRole('button', { name: 'Usar el calculado' }).click()
      const alta = page.getByRole('dialog', { name: 'Añadir un nuevo producto' })
      await expect(alta.getByLabel('Precio de venta por 100 gr')).toHaveValue('800')
      await alta.getByRole('heading', { name: 'Costo y ganancia' }).scrollIntoViewIfNeeded()
      await foto('5-alta')
      expect(await alta.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    })
  })
}

/** Controles y rótulos de los formularios de cálculo que se salen de su marco (vacío = todo adentro). */
const fueraDelMarco = (page: Page) => page.evaluate(() =>
  [...document.querySelectorAll('.card.form, .bloque, .form-producto')].flatMap((marco) => {
    const m = marco.getBoundingClientRect()
    if (!m.width) return []
    const s = getComputedStyle(marco)
    const izq = m.left + parseFloat(s.paddingLeft)
    const der = m.right - parseFloat(s.paddingRight)
    return [...marco.querySelectorAll('.campo, .campo > label, .campo input, .campo select')].flatMap((el) => {
      const r = el.getBoundingClientRect()
      const sobra = Math.max(izq - r.left, r.right - der)
      return r.width && sobra > 0.5 ? [`${el.textContent || el.getAttribute('name')}: ${Math.round(sobra)} px`] : []
    })
  }))

for (const ancho of [1280, 1024, 900, 768, 375, 320]) {
  test(`${ancho} px: los campos de cálculo no se salen del marco`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 800 })
    await mockApi(page, { productos: [JAMON], sugeridos: [JAMON] })
    await page.goto('/calculadora')
    await elegirJamon(page)
    expect.soft(await fueraDelMarco(page), 'producto cargado').toEqual([])
    await page.getByRole('button', { name: 'Producto suelto' }).click()
    for (const forma of ['Por unidad', 'Por kilo', 'Fiambre']) {
      await page.getByRole('button', { name: forma }).click()
      expect.soft(await fueraDelMarco(page), forma).toEqual([])
    }
    await page.getByRole('textbox', { name: 'Costo de la pieza entera' }).fill('20000')
    await page.getByRole('textbox', { name: 'Peso de la pieza, en kg' }).fill('4')
    await page.getByRole('textbox', { name: '% de ganancia: menos de 250 g' }).fill('60')
    await page.getByRole('textbox', { name: '% de ganancia: llevando 250 g o más' }).fill('30')
    await page.getByRole('button', { name: 'Usar el calculado' }).click()
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Costo y ganancia' })).toBeAttached()
    expect.soft(await fueraDelMarco(page), 'formulario de producto').toEqual([])
  })
}

for (const ancho of [1280, 375, 320]) {
  test(`${ancho} px: una categoría de 40 caracteres no desborda el formulario de edición`, async ({ page }) => {
    const larga = 'Fiambres y embutidos artesanales del sur' // 40 caracteres, el máximo
    await page.setViewportSize({ width: ancho, height: 800 })
    await mockApi(page, { productos: [prod(1, { categoria: larga, tipo: 'pesable' })] })
    await page.route('**/api/v1/categories', (route) => route.fulfill({ json: { items: [{ id: 3, nombre: larga, tramos: false }] } }))
    await page.goto('/productos')
    await page.getByRole('button', { name: 'Editar' }).first().click()
    await expect(page.getByRole('dialog').getByLabel('Categoría', { exact: true })).toHaveValue(larga)
    expect(await fueraDelMarco(page)).toEqual([])
  })
}
