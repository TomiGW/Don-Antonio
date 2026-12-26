/** Llamadas a la API de ventas, más el aviso global "las ventas cambiaron". */
import { api, apiBlob } from './client'
import type { Tipo } from './products'

export type FormaPago = 'efectivo' | 'transferencia' | 'debito'

export const FORMAS_DE_PAGO: { valor: FormaPago; etiqueta: string }[] = [
  { valor: 'efectivo', etiqueta: 'Efectivo' },
  { valor: 'transferencia', etiqueta: 'Transferencia' },
  { valor: 'debito', etiqueta: 'Débito' },
]

export interface VentaItem {
  codigo: string
  nombre: string
  tipo: Tipo
  /** Unidades (unitario) o gramos (pesable). */
  cantidad: number
  /** Precio por unidad (unitario) o de toda la línea (pesable). */
  precio_unitario: number
  subtotal: number
}

export interface Venta {
  id: string
  fecha: string
  /** código → cantidad. */
  productos: Record<string, number>
  /** código → precio. */
  precios: Record<string, number>
  items: VentaItem[]
  total: number
  forma_pago: FormaPago
  pago_cliente: number | null
  vuelto: number | null
}

export interface VentaInput {
  items: { codigo: string; cantidad: number }[]
  forma_pago: FormaPago
  /** Solo en efectivo. */
  pago_cliente?: string
}

export interface Stats {
  desde: string
  hasta: string
  total: number
  ventas: number
  ticket_promedio: number
  serie: { fecha: string; total: number; ventas: number }[]
  mas_vendidos: { codigo: string; nombre: string; tipo: Tipo; cantidad: number; facturacion: number }[]
}

export const listSales = (params: { limit?: number; offset?: number }) => {
  const query = new URLSearchParams()
  if (params.limit) query.set('limit', String(params.limit))
  if (params.offset) query.set('offset', String(params.offset))
  const qs = query.toString()
  return api<{ items: Venta[]; total: number }>('GET', `/sales${qs ? `?${qs}` : ''}`)
}

export const createSale = (input: VentaInput) => api<Venta>('POST', '/sales', input)

/** Borra la venta (lógico). Las unidades de productos unitarios vuelven al stock salvo que `devolverStock` sea `false`. */
export const deleteSale = (id: string, devolverStock = true) =>
  api<{ id: string; unidades_devueltas: number }>('DELETE', `/sales/${encodeURIComponent(id)}${devolverStock ? '' : '?devolver_stock=false'}`)

/** Vista previa (SVG) del comprobante interno de una venta. */
export const previewReceipt = (id: string) => api<{ svg: string }>('GET', `/sales/${encodeURIComponent(id)}/receipt`)

/** Imprime el comprobante; el backend lo arma con lo guardado de la venta. */
export const printReceipt = (id: string) => api<{ id: string; impreso: true }>('POST', `/sales/${encodeURIComponent(id)}/receipt`)

export const getSalesStats = () => api<Stats>('GET', '/sales/stats')

/** Descarga el historial completo de ventas en Excel. */
export async function downloadSalesExport() {
  const url = URL.createObjectURL(await apiBlob('/sales/export'))
  const link = document.createElement('a')
  link.href = url
  link.download = 'historial-de-ventas.xlsx'
  link.click()
  URL.revokeObjectURL(url)
}

/** Texto de una cantidad vendida: unidades, o gramos/kg en pesables. */
export const cantidadLabel = (tipo: Tipo, cantidad: number) =>
  tipo === 'unitario' ? `${cantidad} u.` : cantidad >= 1000 ? `${cantidad / 1000} kg` : `${cantidad} g`

/** Aviso global: el listado de ventas (y las métricas) deben recargarse. */
const SALES_CHANGED_EVENT = 'ventas-cambiaron'
export const notifySalesChanged = () => window.dispatchEvent(new Event(SALES_CHANGED_EVENT))
export function onSalesChanged(listener: () => void) {
  window.addEventListener(SALES_CHANGED_EVENT, listener)
  return () => window.removeEventListener(SALES_CHANGED_EVENT, listener)
}
