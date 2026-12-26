import type { Venta } from '../api/sales'

/** Venta en efectivo de ejemplo (datos ficticios) para los tests. */
export function ventaDemo(over: Partial<Venta> = {}): Venta {
  return {
    id: 'V-000123', fecha: '2026-12-26T14:42:00Z', productos: {}, precios: {},
    items: [{ codigo: '1001', nombre: 'Queso cremoso', tipo: 'unitario', cantidad: 1, precio_unitario: 1500, subtotal: 1500 }],
    total: 1500, forma_pago: 'efectivo', pago_cliente: 2000, vuelto: 500,
    ...over,
  }
}

export const SVG_DEMO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 576 400" width="576" height="400"><rect width="576" height="400" fill="#fff"/></svg>'
