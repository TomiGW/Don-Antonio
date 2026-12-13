import { api, apiBlob } from './client'

export type Tipo = 'pesable' | 'unitario'

export interface Producto {
  codigo: string
  nombre: string
  marca: string
  tipo: Tipo
  precio: number | null
  precio_100g: number | null
  precio_250g: number | null
  precio_costo: number
  stock: number
  es_oferta: boolean
  ultimo_ingreso?: string | null
}

/** Datos del formulario de carga/edición. Todos strings: la validación real la hace el backend. */
export interface ProductoInput {
  nombre: string
  marca: string
  tipo: Tipo
  precio?: string
  precio_100g?: string
  precio_250g?: string
  precio_costo: string
  cantidad: string
  distribuidor?: string
  es_oferta: boolean
}

export interface LoadResult { codigo: string; accion: 'created' | 'stock_added' | 'updated'; stock: number }

export interface RowIssue { row: number; codigo: string | null; field?: string; code: string; message: string }
export interface DryRunResult {
  batchId: string | null
  canContinue: boolean
  summary: { totalRows: number; newProducts: number; existingProducts: number; errorRows: number; unitsToAdd: number }
  errors: RowIssue[]; totalErrors: number; errorsTruncated: boolean
  warnings: RowIssue[]; totalWarnings: number; warningsTruncated: boolean
}
export interface CommitResult { batchId: string; created: number; updated: number; stockAdded: number }

export const listProducts = (p: { q?: string; limit?: number; offset?: number }) => {
  const qs = new URLSearchParams()
  if (p.q) qs.set('q', p.q)
  if (p.limit) qs.set('limit', String(p.limit))
  if (p.offset) qs.set('offset', String(p.offset))
  const s = qs.toString()
  return api<{ items: Producto[]; total: number }>('GET', `/products${s ? `?${s}` : ''}`)
}

export const suggestProducts = (q: string) =>
  api<{ items: Producto[] }>('GET', `/products/suggest?q=${encodeURIComponent(q)}`)

/** Sin `codigo` crea un producto; con `codigo` actualiza sus datos y suma la cantidad al stock. */
export const loadProduct = (input: ProductoInput, codigo?: string) =>
  api<LoadResult>('POST', '/products', { ...clean(input), ...(codigo ? { codigo } : {}) })

export const editProduct = (codigo: string, fields: Partial<Omit<ProductoInput, 'cantidad' | 'distribuidor'>>) =>
  api<{ codigo: string }>('PATCH', `/products/${encodeURIComponent(codigo)}`, clean(fields))

export const adjustStock = (codigo: string, stock: number) =>
  api<{ codigo: string; stock: number }>('PATCH', `/products/${encodeURIComponent(codigo)}/stock`, { stock })

export const deleteProducts = (codes: string[]) =>
  api<{ deleted: string[]; warnings: { codigo: string; message: string }[] }>('DELETE', '/products', { codes })

export const dryRunImport = (file: File) => {
  const fd = new FormData()
  fd.append('file', file)
  return api<DryRunResult>('POST', '/imports/products/dry-run', fd)
}
export const commitImport = (batchId: string) => api<CommitResult>('POST', `/imports/products/${batchId}/commit`)
export const cancelImport = (batchId: string) => api<void>('DELETE', `/imports/products/${batchId}`)

export async function downloadTemplate() {
  const url = URL.createObjectURL(await apiBlob('/imports/products/template'))
  const a = document.createElement('a')
  a.href = url
  a.download = 'plantilla-productos.xlsx'
  a.click()
  URL.revokeObjectURL(url)
}

/** Quita los campos vacíos para que el backend los marque como faltantes (y no como inválidos). */
function clean(input: object) {
  return Object.fromEntries(Object.entries(input).filter(([, v]) => v !== '' && v !== undefined))
}

/** Aviso global: el listado de productos debe recargarse (tras cargar, importar, editar o eliminar). */
const EVENT = 'productos-cambiaron'
export const notifyProductsChanged = () => window.dispatchEvent(new Event(EVENT))
export function onProductsChanged(fn: () => void) {
  window.addEventListener(EVENT, fn)
  return () => window.removeEventListener(EVENT, fn)
}
