import type { Page } from '@playwright/test'
import { previewSimulado } from '../src/test/preview'

/** Producto ficticio para las respuestas simuladas de la API. */
export function prod(n: number, over: Record<string, unknown> = {}) {
  return {
    codigo: String(1000 + n), nombre: `Queso cremoso ${n}`, marca: 'Marca Demo', descripcion: null, categoria: 'Lacteos', tipo: 'unitario',
    precio: 1500, precio_100g: null, precio_250g: null, precio_costo: null, stock: 10, es_oferta: false, ultimo_ingreso: null, ...over,
  }
}

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) })

/**
 * Simula toda la API (/api/v1/**) con page.route: sin backend real ni credenciales. La sesión se "recupera"
 * con POST /auth/refresh, así que se entra directo a las pantallas internas.
 */
export async function mockApi(page: Page, opts: { productos?: unknown[]; sugeridos?: unknown[]; loadError?: boolean } = {}) {
  const productos = opts.productos ?? []
  const sugeridos = opts.sugeridos ?? []
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace('/api/v1', '')
    const method = route.request().method()
    if (path === '/auth/refresh') return route.fulfill(json({ accessToken: 'token-de-prueba' }))
    if (path === '/categories') return route.fulfill(json({ items: [{ id: 1, nombre: 'Lacteos', tramos: false }, { id: 2, nombre: 'Fiambres', tramos: true }] }))
    if (path === '/products/price-preview') return route.fulfill(json(previewSimulado(route.request().postDataJSON())))
    if (path.startsWith('/products/') && method === 'PATCH') return route.fulfill(json({ codigo: path.split('/')[2] }))
    if (path === '/products/suggest') return route.fulfill(json({ items: sugeridos }))
    if (path === '/products' && method === 'POST') {
      return opts.loadError
        ? route.fulfill(json({ error: { code: 'VALIDATION', message: 'Revisá los datos del producto.', details: [] } }, 400))
        : route.fulfill(json({ codigo: '2000', accion: 'created', stock: 1 }, 201))
    }
    if (path === '/products') return route.fulfill(json({ items: productos, total: productos.length }))
    if (path === '/sales/stats') return route.fulfill(json({ total: 0, ventas: 0, ticket_promedio: 0, serie: [], mas_vendidos: [] }))
    if (path === '/sales') return route.fulfill(json({ items: [], total: 0 }))
    return route.fulfill(json({ error: { code: 'NOT_MOCKED', message: `Sin simular: ${method} ${path}` } }, 404))
  })
}
