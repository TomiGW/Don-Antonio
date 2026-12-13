import { normalizeKey } from './normalize.js'

export type FieldCode = 'MISSING' | 'INVALID'
export interface FieldError { field: string; code: FieldCode; message: string }

export const missingMsg = (f: string) => `Falta cargar el siguiente dato: '${f}'.`
export const invalidMsg = (f: string) => `El valor cargado en '${f}' es incorrecto.`

export interface ProductInput {
  codigo: string | null
  nombre: string
  marca: string
  tipo: 'pesable' | 'unitario'
  precio: string | null
  precio_100g: string | null
  precio_250g: string | null
  precio_costo: string
  cantidad: number
  distribuidor: string | null
  es_oferta: boolean
}

export type ValidationResult = { ok: true; value: ProductInput } | { ok: false; errors: FieldError[] }

export const MAX_QUANTITY = 1_000_000
const MAX_PRICE = 9_999_999.99
const CODE_RE = /^[A-Za-z0-9._-]{1,32}$/
const CONTROL_RE = /[\u0000-\u001f\u007f]/
const FORMULA_START = /^[=+\-@]/

const isBlank = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '')

class Collector {
  errors: FieldError[] = []
  missing(f: string) { this.errors.push({ field: f, code: 'MISSING', message: missingMsg(f) }) }
  invalid(f: string) { this.errors.push({ field: f, code: 'INVALID', message: invalidMsg(f) }) }
}

function parseText(v: unknown, max: number): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) v = String(v)
  if (typeof v !== 'string') return null
  const t = v.trim()
  if (t.length === 0 || t.length > max || CONTROL_RE.test(t) || FORMULA_START.test(t)) return null
  return t
}

/** Devuelve el precio como string con 2 decimales (apto para NUMERIC) o null si es inválido. */
function parseMoney(v: unknown): string | null {
  let n: number
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) return null
    n = v
  } else if (typeof v === 'string') {
    const t = v.trim()
    if (!/^\d+([.,]\d{1,2})?$/.test(t)) return null
    n = Number(t.replace(',', '.'))
  } else return null
  if (n < 0 || n > MAX_PRICE) return null
  return n.toFixed(2)
}

function parseQuantity(v: unknown): number | null {
  let n: number
  if (typeof v === 'number') n = v
  else if (typeof v === 'string' && /^\d+$/.test(v.trim())) n = Number(v.trim())
  else return null
  return Number.isInteger(n) && n >= 0 && n <= MAX_QUANTITY ? n : null
}

function parseBool(v: unknown): boolean | null {
  if (isBlank(v)) return false
  if (typeof v === 'boolean') return v
  if (v === 1 || v === 0) return v === 1
  if (typeof v !== 'string') return null
  const k = normalizeKey(v)
  if (['si', 'true', '1'].includes(k)) return true
  if (['no', 'false', '0'].includes(k)) return false
  return null
}

export function validateProductInput(raw: Record<string, unknown>, opts: { requireCode?: boolean } = {}): ValidationResult {
  const c = new Collector()

  let codigo: string | null = null
  if (isBlank(raw.codigo)) { if (opts.requireCode) c.missing('codigo') }
  else if (typeof raw.codigo === 'string' && CODE_RE.test(raw.codigo.trim())) codigo = raw.codigo.trim().toUpperCase()
  else c.invalid('codigo')

  const text = (f: 'nombre' | 'marca', max: number) => {
    if (isBlank(raw[f])) { c.missing(f); return '' }
    const t = parseText(raw[f], max)
    if (t === null) { c.invalid(f); return '' }
    return t
  }
  const nombre = text('nombre', 120)
  const marca = text('marca', 80)

  let tipo: ProductInput['tipo'] | null = null
  if (isBlank(raw.tipo)) c.missing('tipo')
  else {
    const k = typeof raw.tipo === 'string' ? normalizeKey(raw.tipo) : ''
    if (k === 'pesable' || k === 'unitario') tipo = k
    else c.invalid('tipo')
  }

  const money = (f: string, required: boolean, forbidden: boolean): string | null => {
    const v = raw[f]
    if (isBlank(v)) { if (required) c.missing(f); return null }
    if (forbidden) { c.invalid(f); return null }
    const m = parseMoney(v)
    if (m === null) c.invalid(f)
    return m
  }
  let precio: string | null = null, p100: string | null = null, p250: string | null = null
  if (tipo === 'unitario') {
    precio = money('precio', true, false)
    p100 = money('precio_100g', false, true)
    p250 = money('precio_250g', false, true)
  } else if (tipo === 'pesable') {
    precio = money('precio', false, true)
    p100 = money('precio_100g', true, false)
    p250 = money('precio_250g', true, false)
  }
  const costo = money('precio_costo', true, false)

  let cantidad = 0
  if (isBlank(raw.cantidad)) c.missing('cantidad')
  else {
    const q = parseQuantity(raw.cantidad)
    if (q === null) c.invalid('cantidad'); else cantidad = q
  }

  let distribuidor: string | null = null
  if (!isBlank(raw.distribuidor)) {
    distribuidor = parseText(raw.distribuidor, 80)
    if (distribuidor === null) c.invalid('distribuidor')
  }

  const oferta = parseBool(raw.es_oferta)
  if (oferta === null) c.invalid('es_oferta')

  if (c.errors.length) return { ok: false, errors: c.errors }
  return {
    ok: true,
    value: {
      codigo, nombre, marca, tipo: tipo!, precio, precio_100g: p100, precio_250g: p250,
      precio_costo: costo!, cantidad, distribuidor, es_oferta: oferta!,
    },
  }
}
