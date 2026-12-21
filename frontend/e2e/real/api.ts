import type { APIRequestContext } from '@playwright/test'

/** Credenciales de prueba: SOLO desde variables de entorno (nunca en el repo ni en logs). */
export const E2E_USER = process.env.E2E_USER
export const E2E_PASSWORD = process.env.E2E_PASSWORD
export const hayCredenciales = !!E2E_USER && !!E2E_PASSWORD
export const MOTIVO_SKIP = 'Faltan las variables de entorno E2E_USER y E2E_PASSWORD (ver "Tests" en docs/frontend.md).'

const BASE = '/api/v1'

/** Cliente de la API autenticado, para preparar y limpiar datos. Hace UN solo login (el backend limita 5 por minuto). */
export class ApiE2E {
  private token = ''
  get autenticado() { return this.token !== '' }
  constructor(private request: APIRequestContext) {}

  async login() {
    const r = await this.request.post(`${BASE}/auth/login`, { data: { username: E2E_USER, password: E2E_PASSWORD } })
    if (!r.ok()) throw new Error(`No se pudo iniciar sesión con la API (HTTP ${r.status()}). Revisá E2E_USER / E2E_PASSWORD y que el backend esté corriendo.`)
    this.token = ((await r.json()) as { accessToken: string }).accessToken
  }

  private headers() { return { authorization: `Bearer ${this.token}` } }

  async get<T>(path: string): Promise<T> {
    const r = await this.request.get(BASE + path, { headers: this.headers() })
    if (!r.ok()) throw new Error(`GET ${path} -> ${r.status()}`)
    return (await r.json()) as T
  }

  async categorias() { return (await this.get<{ items: { nombre: string }[] }>('/categories')).items.map((c) => c.nombre) }

  /** Crea un producto unitario de prueba y devuelve su código. */
  async crearProducto(nombre: string, categoria: string): Promise<string> {
    const r = await this.request.post(`${BASE}/products`, {
      headers: this.headers(),
      data: { nombre, marca: 'E2E Marca', categoria, tipo: 'unitario', precio: '1000', cantidad: '3', es_oferta: false },
    })
    if (!r.ok()) throw new Error(`No se pudo crear el producto de prueba (HTTP ${r.status()}).`)
    return ((await r.json()) as { codigo: string }).codigo
  }

  /**
   * Limpieza: borra SOLO lo creado por esta corrida (nombre que empieza con `prefijo`, p. ej. "E2E-1734000000000").
   * Primero las ventas que contienen esos productos (devuelve el stock), después los productos.
   */
  async limpiar(prefijo: string) {
    const { items } = await this.get<{ items: { codigo: string; nombre: string }[] }>(`/products?q=${encodeURIComponent(prefijo)}&limit=200`)
    const propios = items.filter((p) => p.nombre.startsWith(prefijo)).map((p) => p.codigo)
    if (propios.length === 0) return
    const ventas = await this.get<{ items: { id: string; items: { codigo: string }[] }[] }>('/sales?limit=200')
    for (const v of ventas.items) {
      if (v.items.some((i) => propios.includes(i.codigo))) {
        await this.request.delete(`${BASE}/sales/${encodeURIComponent(v.id)}`, { headers: this.headers() })
      }
    }
    await this.request.delete(`${BASE}/products`, { headers: this.headers(), data: { codes: propios } })
  }

  /** Cantidad de productos activos cuyo nombre empieza con `prefijo` (para comprobar que no quedó nada). */
  async restantes(prefijo: string) {
    const { items } = await this.get<{ items: { nombre: string }[] }>(`/products?q=${encodeURIComponent(prefijo)}&limit=200`)
    return items.filter((p) => p.nombre.startsWith(prefijo)).length
  }
}
