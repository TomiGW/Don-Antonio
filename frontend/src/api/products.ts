/** Llamadas a la API de productos y de la carga masiva, más el aviso global "los productos cambiaron". */
import { api, apiBlob } from './client'

export type Tipo = 'pesable' | 'unitario'

export interface Producto {
  codigo: string
  nombre: string
  marca: string
  descripcion: string | null
  /** null en productos viejos que todavía no tienen categoría. */
  categoria: string | null
  tipo: Tipo
  /** Precio por unidad (unitario) o por kilo (pesable que no es de Fiambres). */
  precio: number | null
  precio_100g: number | null
  precio_250g: number | null
  /** null = producto sin costo informado. */
  precio_costo: number | null
  stock: number
  es_oferta: boolean
  ultimo_ingreso?: string | null
  /** Datos de la calculadora (solo pesables); ausente o null = sin dato. */
  peso_pieza_kg?: number | null
  merma_pct?: number | null
  margen_kg_pct?: number | null
  margen_menor_250_pct?: number | null
  margen_desde_250_pct?: number | null
}

/** Cómo se calcula el precio sugerido: por unidad, por kilo o por tramos cada 100 g (Fiambres). */
export type Modalidad = 'unidad' | 'kilo' | 'tramos'

export interface PricePreviewInput {
  modalidad: Modalidad
  precio_costo: string
  peso_pieza_kg?: string
  merma_pct?: string
  /** Solo `unidad`. No se guarda. */
  margen_pct?: string
  margen_kg_pct?: string
  margen_menor_250_pct?: string
  margen_desde_250_pct?: string
}

export interface PricePreview {
  modalidad: Modalidad
  precio: number | null
  precio_100g: number | null
  precio_250g: number | null
  precio_kg_referencia: number | null
  costo_kg: number | null
  faltan: string[]
  fuera_de_rango: string[]
}

/** Datos del formulario de carga/edición. Todos strings: la validación real la hace el backend. */
export interface ProductoInput {
  nombre: string
  marca: string
  /** Nombre de una categoría existente. */
  categoria: string
  /** Se combina con cualquier categoría. */
  tipo: Tipo
  descripcion?: string
  precio?: string
  precio_100g?: string
  precio_250g?: string
  /** Opcional. Vacío = no se informa (conserva el actual); "-" = dejar sin costo. */
  precio_costo?: string
  cantidad: string
  distribuidor?: string
  es_oferta: boolean
  /** Datos de pieza (solo pesables). Vacío = conserva el actual; null = borrarlo. */
  peso_pieza_kg?: string | null
  merma_pct?: string | null
  margen_kg_pct?: string | null
  margen_menor_250_pct?: string | null
  margen_desde_250_pct?: string | null
}

export interface LoadResult { codigo: string; accion: 'created' | 'stock_added' | 'updated'; stock: number }

/** Error o advertencia de una fila del Excel (`row` = número de fila en la planilla). */
export interface RowIssue { row: number; codigo: string | null; field?: string; code: string; message: string }
/** Informe de validar un Excel sin guardarlo. `batchId` solo existe si `canContinue` (no hay errores). */
export interface DryRunResult {
  batchId: string | null
  canContinue: boolean
  summary: { totalRows: number; newProducts: number; existingProducts: number; codesToGenerate: number; errorRows: number; unitsToAdd: number }
  errors: RowIssue[]; totalErrors: number; errorsTruncated: boolean
  warnings: RowIssue[]; totalWarnings: number; warningsTruncated: boolean
}
export interface CommitResult { batchId: string; created: number; updated: number; stockAdded: number }

/** Listado paginado de productos activos; `q` busca por nombre o código. */
export const listProducts = (params: { q?: string; limit?: number; offset?: number }) => {
  const query = new URLSearchParams()
  if (params.q) query.set('q', params.q)
  if (params.limit) query.set('limit', String(params.limit))
  if (params.offset) query.set('offset', String(params.offset))
  const queryString = query.toString()
  return api<{ items: Producto[]; total: number }>('GET', `/products${queryString ? `?${queryString}` : ''}`)
}

/** Autocompletado por nombre o código (máx. 10). */
export const suggestProducts = (q: string) =>
  api<{ items: Producto[] }>('GET', `/products/suggest?q=${encodeURIComponent(q)}`)

/** Sin `codigo` crea un producto; con `codigo` actualiza sus datos y suma la cantidad al stock. */
export const loadProduct = (input: ProductoInput, codigo?: string) =>
  api<LoadResult>('POST', '/products', { ...clean(input), ...(codigo ? { codigo } : {}) })

/** Campos editables del catálogo; `descripcion: null` borra la descripción. */
type ProductoEdit = Partial<Omit<ProductoInput, 'cantidad' | 'distribuidor' | 'descripcion'>> & { descripcion?: string | null }

/** Edita datos del catálogo (no stock ni código). */
export const editProduct = (codigo: string, fields: ProductoEdit) =>
  api<{ codigo: string }>('PATCH', `/products/${encodeURIComponent(codigo)}`, clean(fields))

/** Precio sugerido para unos datos de costo (no lee ni escribe productos). */
export const previewPrice = (input: PricePreviewInput) => api<PricePreview>('POST', '/products/price-preview', clean(input))

/** Ajuste manual de stock: fija el valor absoluto. */
export const adjustStock = (codigo: string, stock: number) =>
  api<{ codigo: string; stock: number }>('PATCH', `/products/${encodeURIComponent(codigo)}/stock`, { stock })

/** Borrado lógico de uno o varios productos por código. */
export const deleteProducts = (codes: string[]) =>
  api<{ deleted: string[]; warnings: { codigo: string; message: string }[] }>('DELETE', '/products', { codes })

/** Paso 1 de la carga masiva: valida el archivo sin guardar. */
export const dryRunImport = (file: File) => {
  const formData = new FormData()
  formData.append('file', file)
  return api<DryRunResult>('POST', '/imports/products/dry-run', formData)
}
/** Paso 2: aplica el lote validado. */
export const commitImport = (batchId: string) => api<CommitResult>('POST', `/imports/products/${batchId}/commit`)
export const cancelImport = (batchId: string) => api<void>('DELETE', `/imports/products/${batchId}`)

/** Descarga un archivo Excel desde `path` con el nombre dado. */
async function downloadXlsx(path: string, filename: string) {
  const url = URL.createObjectURL(await apiBlob(path))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

/** Descarga la plantilla Excel para la carga masiva. */
export const downloadTemplate = () => downloadXlsx('/imports/products/template', 'plantilla-productos.xlsx')

/** Descarga todos los productos activos en el formato de la plantilla (ordenados por categoría). */
export const downloadExport = () =>
  downloadXlsx('/imports/products/export', `productos-${new Date().toLocaleDateString('en-CA')}.xlsx`)

/** Quita los campos vacíos para que el backend los marque como faltantes (y no como inválidos). */
function clean(input: object) {
  return Object.fromEntries(Object.entries(input).filter(([, v]) => v !== '' && v !== undefined))
}

/** Aviso global: el listado de productos debe recargarse (tras cargar, importar, editar o eliminar). */
const PRODUCTS_CHANGED_EVENT = 'productos-cambiaron'
export const notifyProductsChanged = () => window.dispatchEvent(new Event(PRODUCTS_CHANGED_EVENT))
/** Suscribe `listener` al aviso; devuelve la función para desuscribirse. */
export function onProductsChanged(listener: () => void) {
  window.addEventListener(PRODUCTS_CHANGED_EVENT, listener)
  return () => window.removeEventListener(PRODUCTS_CHANGED_EVENT, listener)
}
