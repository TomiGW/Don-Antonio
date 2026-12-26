/**
 * Comprobante interno de venta (no es una factura fiscal) para la SCH-370B con rollo continuo de 80 mm
 * (72 mm imprimibles = 576 puntos a 203 dpi). El largo depende de la venta.
 */
import { PAYMENT_LABEL, type PaymentMethod } from '../domain/sales.js'
import { FONT_DOTS, formatDateTime, formatMoney, formatWeight, sanitize, svgPage, svgText, textCommand, wrapName } from './tspl.js'

/** Venta guardada que se dibuja en el comprobante. Importes en centavos; `fecha` es el momento de la venta. */
export interface ReceiptData {
  codigo: string
  fecha: Date
  items: {
    nombre: string
    tipo: 'pesable' | 'unitario'
    /** Unidades (unitario) o gramos (pesable). */
    cantidad: number
    /** Precio por unidad (unitario); en pesables es el de toda la línea y no se usa. */
    unitCents: number
    subtotalCents: number
  }[]
  totalCents: number
  formaPago: PaymentMethod
  pagoCents: number | null
  vueltoCents: number | null
}

const PAPER_W = 576
const LEFT = 16
const RIGHT = 544
const DETAIL_X = 32
const NAME_COLS = 33 // fuente "3" (16 pt de ancho) sobre 528 pt
const START_Y = 16
const BOTTOM_MARGIN = 24
const MAX_BIG_TOTAL_CHARS = 12

type Font = keyof typeof FONT_DOTS
export type ReceiptElement =
  | { kind: 'text'; x: number; y: number; font: Font; text: string }
  | { kind: 'bar'; x: number; y: number; w: number; h: number }

/** Layout único del comprobante: lo usan tanto la impresión (TSPL) como la vista previa (SVG). */
export function layoutReceipt(d: ReceiptData): { elements: ReceiptElement[]; height: number } {
  const elements: ReceiptElement[] = []
  let y = START_Y

  const put = (x: number, atY: number, font: Font, text: string) => {
    elements.push({ kind: 'text', x, y: atY, font, text: sanitize(text) })
  }
  const width = (font: Font, text: string) => sanitize(text).length * FONT_DOTS[font].w
  const centered = (font: Font, text: string) => put(LEFT + Math.floor((RIGHT - LEFT - width(font, text)) / 2), y, font, text)
  const right = (atY: number, font: Font, text: string) => put(RIGHT - width(font, text), atY, font, text)
  const separator = () => {
    elements.push({ kind: 'bar', x: LEFT, y, w: RIGHT - LEFT, h: 2 })
    y += 18
  }
  const row = (label: string, value: string) => {
    put(LEFT, y, '3', label)
    right(y, '3', value)
    y += 30
  }

  centered('5', 'Don Antonio'); y += 60
  centered('3', 'Comprobante de venta'); y += 32
  centered('3', 'NO VÁLIDO COMO FACTURA'); y += 40
  separator()
  put(LEFT, y, '3', d.codigo)
  right(y, '3', formatDateTime(d.fecha))
  y += 36
  separator()

  for (const item of d.items) {
    for (const line of wrapName(sanitize(item.nombre), NAME_COLS)) { put(LEFT, y, '3', line); y += 30 }
    const detail = item.tipo === 'pesable' ? formatWeight(item.cantidad) : `${item.cantidad} x ${formatMoney(item.unitCents)}`
    const amount = formatMoney(item.subtotalCents)
    put(DETAIL_X, y, '3', detail)
    if (DETAIL_X + width('3', detail) + FONT_DOTS['3'].w > RIGHT - width('3', amount)) y += 30 // no entran en la misma línea
    right(y, '3', amount)
    y += 38
  }

  separator()
  const total = formatMoney(d.totalCents)
  const big = total.length <= MAX_BIG_TOTAL_CHARS
  const totalFont = big ? '5' : '4'
  put(LEFT, big ? y + 12 : y, '4', 'TOTAL')
  // Si el importe se encima con la palabra, baja a la línea siguiente.
  if (RIGHT - width(totalFont, total) < LEFT + width('4', 'TOTAL') + FONT_DOTS['4'].w) y += 40
  right(y, totalFont, total)
  y += 64

  row('Forma de pago', PAYMENT_LABEL[d.formaPago])
  if (d.formaPago === 'efectivo') {
    if (d.pagoCents !== null) row('Paga con', formatMoney(d.pagoCents))
    if (d.vueltoCents !== null) row('Vuelto', formatMoney(d.vueltoCents))
  }

  return { elements, height: y + BOTTOM_MARGIN }
}

/** Comandos TSPL (en latin1) para imprimir el comprobante; el alto del papel se calcula según la venta. */
export function buildReceiptTspl(d: ReceiptData): Buffer {
  const { elements, height } = layoutReceipt(d)
  const cmds: string[] = [
    `SIZE 72 mm,${Math.ceil(height / 8)} mm`,
    'GAP 0 mm,0 mm',
    'SPEED 5',
    'DENSITY 7',
    'DIRECTION 1,0',
    'REFERENCE 0,0',
    'SET TEAR ON',
    'CODEPAGE 1252',
    'CLS',
    ...elements.map((e) => (e.kind === 'bar' ? `BAR ${e.x},${e.y},${e.w},${e.h}` : textCommand(e))),
    'PRINT 1,1',
  ]
  return Buffer.from(cmds.join('\r\n') + '\r\n', 'latin1')
}

/** Vista previa aproximada del comprobante como SVG (se genera al vuelo, no se guarda). */
export function renderReceiptSvg(d: ReceiptData): string {
  const { elements, height } = layoutReceipt(d)
  const body = elements.map((e) => (e.kind === 'bar' ? `<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}"/>` : svgText(e))).join('')
  return svgPage(PAPER_W, height, body)
}
