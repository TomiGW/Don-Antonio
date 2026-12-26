/**
 * Validación de los datos de un producto (carga manual, edición y carga masiva por Excel).
 *
 * Una sola función (`validateProductInput`) valida todo y devuelve los datos ya normalizados
 * (precios como string con 2 decimales, código en mayúsculas, categoría con su nombre oficial) o la lista de
 * errores por campo con los mensajes del documento de requisitos.
 *
 * El tipo (pesable / unitario) se elige junto con la categoría. Qué precios se piden depende de ambos (ver `priceShape`).
 */
import { findCategory, parseKind, priceShape, type Category, type CategoryIndex, type Kind } from './categories.js'
import { normalizeKey } from './normalize.js'

export type FieldCode = 'MISSING' | 'INVALID'
export interface FieldError { field: string; code: FieldCode; message: string }

export const missingMsg = (field: string) => `Falta cargar el siguiente dato: '${field}'.`
export const invalidMsg = (field: string) => `El valor cargado en '${field}' es incorrecto.`

/** Producto validado y normalizado, listo para guardarse. Los nombres de campo son los de la API. */
export interface ProductInput {
  /** Código del producto; `null` = producto nuevo (se genera uno `P-000123`). */
  codigo: string | null
  nombre: string
  marca: string
  /** Texto libre opcional. */
  descripcion: string | null
  /** Nombre oficial de la categoría (lo cargado puede venir con otra capitalización o sin tildes). */
  categoria: string
  categoria_id: number
  tipo: Kind
  /** Precio por unidad (unitarios) o por kilo (pesables de una categoría sin tramos). */
  precio: string | null
  /** Precio cada 100 g (solo pesables de una categoría por tramos, hoy Fiambres). */
  precio_100g: string | null
  /** Precio cada 100 g llevando 250 g o más (ídem). */
  precio_250g: string | null
  /**
   * Costo (opcional): `undefined` = no informado (producto nuevo -> NULL; existente -> conserva el costo actual),
   * `null` = el usuario cargó "-" (queda sin costo; en un existente lo borra), string = valor con 2 decimales.
   */
  precio_costo?: string | null
  /** Unidades que ingresan (se suman al stock). */
  cantidad: number
  distribuidor: string | null
  es_oferta: boolean
}

export type ValidationResult = { ok: true; value: ProductInput } | { ok: false; errors: FieldError[] }

export const MAX_QUANTITY = 1_000_000
const MAX_PRICE = 9_999_999.99
const MAX_NAME_LENGTH = 120
const MAX_DESCRIPTION_LENGTH = 500
const MAX_CATEGORY_LENGTH = 40
const MAX_BRAND_LENGTH = 80
const MAX_DISTRIBUTOR_LENGTH = 80

/** Código de producto: letras, números, punto, guion y guion bajo (máx. 32). Versión string para los schemas de rutas. */
export const PRODUCT_CODE_PATTERN = '^[A-Za-z0-9._-]{1,32}$'
export const PRODUCT_CODE_RE = new RegExp(PRODUCT_CODE_PATTERN)
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/

const isBlank = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '')

/** Acumula errores de campo mientras se valida (se informan todos juntos, no solo el primero). */
class FieldErrorCollector {
  errors: FieldError[] = []
  missing(field: string) { this.errors.push({ field, code: 'MISSING', message: missingMsg(field) }) }
  invalid(field: string) { this.errors.push({ field, code: 'INVALID', message: invalidMsg(field) }) }
}

/**
 * Texto libre no vacío y sin caracteres de control. `null` si es inválido.
 * Un texto que empiece con `= + - @` es válido: se guarda como dato (consultas siempre parametrizadas)
 * y los exports de ventas lo protegen con apóstrofe; el de productos lo escribe como cadena, nunca como fórmula.
 */
function parseText(value: unknown, maxLength: number): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) value = String(value)
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (text.length === 0 || text.length > maxLength || CONTROL_CHARS_RE.test(text)) return null
  return text
}

/** Nombre de una categoría nueva: texto seguro de hasta 40 caracteres. `null` si es inválido. */
export const parseCategoryName = (value: unknown): string | null => parseText(value, MAX_CATEGORY_LENGTH)

/** Devuelve el precio como string con 2 decimales (apto para NUMERIC) o `null` si es inválido. Acepta coma o punto. */
export function parseMoney(value: unknown): string | null {
  let amount: number
  if (typeof value === 'number') {
    const hasMoreThanCents = Math.abs(value * 100 - Math.round(value * 100)) > 1e-6
    if (!Number.isFinite(value) || hasMoreThanCents) return null
    amount = value
  } else if (typeof value === 'string') {
    const text = value.trim()
    if (!/^\d+([.,]\d{1,2})?$/.test(text)) return null
    amount = Number(text.replace(',', '.'))
  } else return null
  if (amount < 0 || amount > MAX_PRICE) return null
  return amount.toFixed(2)
}

/** Cantidad entera entre 0 y `MAX_QUANTITY`. */
function parseQuantity(value: unknown): number | null {
  let n: number
  if (typeof value === 'number') n = value
  else if (typeof value === 'string' && /^\d+$/.test(value.trim())) n = Number(value.trim())
  else return null
  return Number.isInteger(n) && n >= 0 && n <= MAX_QUANTITY ? n : null
}

/** Booleano tolerante (Excel/formularios): sí/no/true/false/1/0. Vacío = false. `null` si no se entiende. */
function parseBoolean(value: unknown): boolean | null {
  if (isBlank(value)) return false
  if (typeof value === 'boolean') return value
  if (value === 1 || value === 0) return value === 1
  if (typeof value !== 'string') return null
  const key = normalizeKey(value)
  if (['si', 'true', '1'].includes(key)) return true
  if (['no', 'false', '0'].includes(key)) return false
  return null
}

/**
 * Valida y normaliza los datos crudos de un producto.
 *
 * Reglas de precio (según tipo y categoría): un unitario exige `precio` (por unidad); un pesable de una categoría
 * por tramos (Fiambres) exige `precio_100g` y `precio_250g`; un pesable de cualquier otra categoría exige `precio`
 * (por kilo). Los precios que no corresponden se rechazan.
 * @param categories categorías existentes: la cargada tiene que ser una de ellas.
 * @param opts.requireCode exige que venga `codigo` (no se usa hoy: el código es opcional en todos los flujos).
 */
export function validateProductInput(
  raw: Record<string, unknown>, categories: CategoryIndex, opts: { requireCode?: boolean } = {},
): ValidationResult {
  const collector = new FieldErrorCollector()

  let codigo: string | null = null
  if (isBlank(raw.codigo)) { if (opts.requireCode) collector.missing('codigo') }
  else if (typeof raw.codigo === 'string' && PRODUCT_CODE_RE.test(raw.codigo.trim())) codigo = raw.codigo.trim().toUpperCase()
  else collector.invalid('codigo')

  const requiredText = (field: 'nombre' | 'marca', maxLength: number): string => {
    if (isBlank(raw[field])) { collector.missing(field); return '' }
    const text = parseText(raw[field], maxLength)
    if (text === null) { collector.invalid(field); return '' }
    return text
  }
  const nombre = requiredText('nombre', MAX_NAME_LENGTH)
  const marca = requiredText('marca', MAX_BRAND_LENGTH)

  let descripcion: string | null = null
  if (!isBlank(raw.descripcion)) {
    descripcion = parseText(raw.descripcion, MAX_DESCRIPTION_LENGTH)
    if (descripcion === null) collector.invalid('descripcion')
  }

  let category: Category | undefined
  if (isBlank(raw.categoria)) collector.missing('categoria')
  else {
    category = findCategory(categories, raw.categoria)
    if (!category) collector.invalid('categoria')
  }

  let tipo: Kind | null = null
  if (isBlank(raw.tipo)) collector.missing('tipo')
  else {
    tipo = parseKind(raw.tipo)
    if (!tipo) collector.invalid('tipo')
  }

  /** Precio de un campo: `required` = obligatorio; `forbidden` = no corresponde a este producto (si viene cargado es error). */
  const priceField = (field: string, mode: 'required' | 'forbidden'): string | null => {
    const value = raw[field]
    if (isBlank(value)) { if (mode === 'required') collector.missing(field); return null }
    if (mode === 'forbidden') { collector.invalid(field); return null }
    const price = parseMoney(value)
    if (price === null) collector.invalid(field)
    return price
  }
  let precio: string | null = null, precio100g: string | null = null, precio250g: string | null = null
  const shape = priceShape(tipo, category)
  if (shape === 'single') {
    precio = priceField('precio', 'required')
    precio100g = priceField('precio_100g', 'forbidden')
    precio250g = priceField('precio_250g', 'forbidden')
  } else if (shape === 'tiers') {
    precio = priceField('precio', 'forbidden')
    precio100g = priceField('precio_100g', 'required')
    precio250g = priceField('precio_250g', 'required')
  }
  // Costo opcional: vacío = undefined (no informado), "-" = null (sin costo), número válido = string.
  let precioCosto: string | null | undefined
  if (!isBlank(raw.precio_costo)) {
    if (typeof raw.precio_costo === 'string' && raw.precio_costo.trim() === '-') precioCosto = null
    else {
      const cost = parseMoney(raw.precio_costo)
      if (cost === null) collector.invalid('precio_costo'); else precioCosto = cost
    }
  }

  let cantidad = 0
  if (isBlank(raw.cantidad)) collector.missing('cantidad')
  else {
    const quantity = parseQuantity(raw.cantidad)
    if (quantity === null) collector.invalid('cantidad'); else cantidad = quantity
  }

  let distribuidor: string | null = null
  if (!isBlank(raw.distribuidor)) {
    distribuidor = parseText(raw.distribuidor, MAX_DISTRIBUTOR_LENGTH)
    if (distribuidor === null) collector.invalid('distribuidor')
  }

  const esOferta = parseBoolean(raw.es_oferta)
  if (esOferta === null) collector.invalid('es_oferta')

  if (collector.errors.length) return { ok: false, errors: collector.errors }
  return {
    ok: true,
    value: {
      codigo, nombre, marca, descripcion, categoria: category!.nombre, categoria_id: category!.id, tipo: tipo!, precio, precio_100g: precio100g, precio_250g: precio250g,
      precio_costo: precioCosto, cantidad, distribuidor, es_oferta: esOferta!,
    },
  }
}
