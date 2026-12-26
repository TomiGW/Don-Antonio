/**
 * Validación y cálculo de una venta manual. Todo el dinero se maneja en centavos enteros (nunca float).
 *
 * Cantidad por línea: unidades en productos unitarios; gramos en pesables (Fiambres).
 * El rango de los gramos y el stock disponible dependen del producto, así que los controla el servicio.
 */
import { calcLabelPrice, type PricedProduct } from './labelPrice.js'
import { PRODUCT_CODE_RE, invalidMsg, missingMsg, parseMoney, type FieldError } from './validation.js'

export const PAYMENT_METHODS = ['efectivo', 'transferencia', 'debito'] as const
export type PaymentMethod = typeof PAYMENT_METHODS[number]
/** Nombre visible de cada forma de pago (Excel y comprobante). */
export const PAYMENT_LABEL: Record<PaymentMethod, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', debito: 'Débito' }

export const MAX_SALE_ITEMS = 100

export interface SaleLineInput { codigo: string; cantidad: number }

/** Venta con la forma correcta (falta cruzarla con los productos). */
export interface SaleInput {
  items: SaleLineInput[]
  formaPago: PaymentMethod
  /** Pago del cliente en centavos; solo en efectivo. */
  pagoClienteCents: number | null
}

export type SaleValidation = { ok: true; value: SaleInput } | { ok: false; errors: FieldError[] }

const isBlank = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '')

/** Cantidad entera positiva (acepta número o texto numérico). */
function parsePositiveInt(v: unknown): number | null {
  const n = typeof v === 'string' && /^\d{1,9}$/.test(v.trim()) ? Number(v.trim()) : v
  return typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 1_000_000 ? n : null
}

/** Valida la forma de la venta: ítems sin repetir, forma de pago, y pago del cliente (solo y obligatorio en efectivo). */
export function validateSaleInput(raw: Record<string, unknown>): SaleValidation {
  const errors: FieldError[] = []
  const missing = (field: string) => errors.push({ field, code: 'MISSING', message: missingMsg(field) })
  const invalid = (field: string) => errors.push({ field, code: 'INVALID', message: invalidMsg(field) })

  const items: SaleLineInput[] = []
  if (!Array.isArray(raw.items) || raw.items.length === 0) missing('items')
  else if (raw.items.length > MAX_SALE_ITEMS) invalid('items')
  else {
    const seen = new Set<string>()
    for (const it of raw.items as Record<string, unknown>[]) {
      const code = typeof it?.codigo === 'string' ? it.codigo.trim().toUpperCase() : ''
      if (!PRODUCT_CODE_RE.test(code) || seen.has(code)) { invalid('codigo'); continue }
      seen.add(code)
      if (isBlank(it.cantidad)) { missing('cantidad'); continue }
      const quantity = parsePositiveInt(it.cantidad)
      if (quantity === null) { invalid('cantidad'); continue }
      items.push({ codigo: code, cantidad: quantity })
    }
  }

  const method = PAYMENT_METHODS.find((m) => m === raw.forma_pago)
  if (isBlank(raw.forma_pago)) missing('forma_pago')
  else if (!method) invalid('forma_pago')

  let pagoClienteCents: number | null = null
  if (method === 'efectivo') {
    if (isBlank(raw.pago_cliente)) missing('pago_cliente')
    else {
      const paid = parseMoney(raw.pago_cliente)
      if (paid === null) invalid('pago_cliente'); else pagoClienteCents = Math.round(Number(paid) * 100)
    }
  } else if (method && !isBlank(raw.pago_cliente)) invalid('pago_cliente')

  if (errors.length) return { ok: false, errors }
  return { ok: true, value: { items, formaPago: method!, pagoClienteCents } }
}

/**
 * Precio de una línea en centavos. Unitario: `unitCents` = precio por unidad. Pesable (cantidad en gramos):
 * `unitCents` = precio de toda la línea (mismo cálculo que las etiquetas).
 */
export function priceLine(p: PricedProduct, quantity: number): { unitCents: number; lineCents: number } {
  if (p.kind === 'unitario') {
    const unitCents = calcLabelPrice(p).totalCents
    return { unitCents, lineCents: unitCents * quantity }
  }
  const lineCents = calcLabelPrice(p, quantity).totalCents
  return { unitCents: lineCents, lineCents }
}
