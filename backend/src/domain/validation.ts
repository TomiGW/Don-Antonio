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
import { MAX_PRICE_CENTS, PRICING_MODES, type PricingInput } from './pricing.js'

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
  /**
   * Datos de pieza de los pesables (ver `pieceFieldsFor`): `undefined` = no informado (conserva el actual),
   * `null` = sin dato (lo borra; también cuando el campo no corresponde al producto), string = valor.
   */
  peso_pieza_kg?: string | null
  merma_pct?: string | null
  margen_kg_pct?: string | null
  margen_menor_250_pct?: string | null
  margen_desde_250_pct?: string | null
  /** Unidades que ingresan (se suman al stock). */
  cantidad: number
  distribuidor: string | null
  es_oferta: boolean
}

export type ValidationResult = { ok: true; value: ProductInput } | { ok: false; errors: FieldError[] }

export const MAX_QUANTITY = 1_000_000
const MAX_PRICE = MAX_PRICE_CENTS / 100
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

/** Un guion en el costo = sin costo. */
const isNoCost = (v: unknown) => typeof v === 'string' && v.trim() === '-'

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

/** Número como string con `decimals` decimales (apto para NUMERIC) entre `min` y `max`, o `null`. Acepta coma o punto. */
function parseDecimal(value: unknown, decimals: number, min: number, max: number): string | null {
  let amount: number
  if (typeof value === 'number') {
    const scaled = value * 10 ** decimals
    if (!Number.isFinite(value) || Math.abs(scaled - Math.round(scaled)) > 1e-6) return null
    amount = value
  } else if (typeof value === 'string') {
    const text = value.trim()
    if (!new RegExp(`^\\d+([.,]\\d{1,${decimals}})?$`).test(text)) return null
    amount = Number(text.replace(',', '.'))
  } else return null
  if (amount < min || amount > max) return null
  return amount.toFixed(decimals)
}

/** Devuelve el precio como string con 2 decimales (apto para NUMERIC) o `null` si es inválido. Acepta coma o punto. */
export const parseMoney = (value: unknown): string | null => parseDecimal(value, 2, 0, MAX_PRICE)

const parseMargin = (value: unknown) => parseDecimal(value, 2, 0, 9999.99)

/** Datos de pieza con su formato (los límites coinciden con las columnas de la migración 006). */
const PIECE_PARSERS = {
  peso_pieza_kg: (value: unknown) => parseDecimal(value, 3, 0.001, 999_999.999),
  merma_pct: (value: unknown) => parseDecimal(value, 2, 0, 99.99),
  margen_kg_pct: parseMargin,
  margen_menor_250_pct: parseMargin,
  margen_desde_250_pct: parseMargin,
}
export type PieceField = keyof typeof PIECE_PARSERS
export const PIECE_FIELDS = Object.keys(PIECE_PARSERS) as PieceField[]

/** Datos de pieza que admite un producto: ninguno los unitarios; los % por tramo solo los pesables por tramos. */
export function pieceFieldsFor(kind: Kind | null, shape: 'tiers' | 'single' | null): PieceField[] {
  if (kind !== 'pesable' || shape === null) return []
  return shape === 'tiers' ? PIECE_FIELDS : ['peso_pieza_kg', 'merma_pct', 'margen_kg_pct']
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
    if (isNoCost(raw.precio_costo)) precioCosto = null
    else {
      const cost = parseMoney(raw.precio_costo)
      if (cost === null) collector.invalid('precio_costo'); else precioCosto = cost
    }
  }

  // Datos de pieza: ausente o vacío = no informado; null = borrar. Los que no corresponden quedan en null.
  const piece: Partial<Record<PieceField, string | null>> = {}
  if (shape !== null) {
    const applicable = pieceFieldsFor(tipo, shape)
    for (const field of PIECE_FIELDS) {
      const value = raw[field]
      if (!applicable.includes(field)) {
        if (!isBlank(value)) collector.invalid(field)
        piece[field] = null
      } else if (value === null) piece[field] = null
      else if (!isBlank(value)) {
        const parsed = PIECE_PARSERS[field](value)
        if (parsed === null) collector.invalid(field); else piece[field] = parsed
      }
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
      precio_costo: precioCosto, ...piece, cantidad, distribuidor, es_oferta: esOferta!,
    },
  }
}

/**
 * Entrada de `POST /products/price-preview`, pasada a las unidades de `suggestPrice`. Un dato ausente, vacío,
 * `null` (o `-` en el costo) no es un error: se informa como faltante. Los que no usa la modalidad se ignoran.
 */
export function validatePreviewInput(
  raw: Record<string, unknown>,
): { ok: true; value: PricingInput } | { ok: false; errors: FieldError[] } {
  const collector = new FieldErrorCollector()

  const mode = PRICING_MODES.find((m) => m === raw.modalidad)
  if (isBlank(raw.modalidad)) collector.missing('modalidad')
  else if (!mode) collector.invalid('modalidad')

  /** Valida el campo (solo si lo usa la modalidad) y lo devuelve como entero en la escala pedida. */
  const scaled = (field: string, used: boolean, parse: (v: unknown) => string | null, factor: number): number | null => {
    const value = raw[field]
    if (!used || isBlank(value)) return null
    const parsed = parse(value)
    if (parsed === null) { collector.invalid(field); return null }
    return Math.round(Number(parsed) * factor)
  }
  const weighed = mode === 'kilo' || mode === 'tramos'
  const tiers = mode === 'tramos'
  const value: PricingInput = {
    mode: mode!,
    costCents: scaled('precio_costo', !isNoCost(raw.precio_costo), parseMoney, 100),
    weightG: scaled('peso_pieza_kg', weighed, PIECE_PARSERS.peso_pieza_kg, 1000),
    wasteBp: scaled('merma_pct', weighed, PIECE_PARSERS.merma_pct, 100),
    marginUnitBp: scaled('margen_pct', mode === 'unidad', parseMargin, 100),
    marginKgBp: scaled('margen_kg_pct', weighed, PIECE_PARSERS.margen_kg_pct, 100),
    marginLt250Bp: scaled('margen_menor_250_pct', tiers, PIECE_PARSERS.margen_menor_250_pct, 100),
    marginGte250Bp: scaled('margen_desde_250_pct', tiers, PIECE_PARSERS.margen_desde_250_pct, 100),
  }

  return collector.errors.length ? { ok: false, errors: collector.errors } : { ok: true, value }
}
