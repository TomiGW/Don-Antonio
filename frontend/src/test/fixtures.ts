import type { Producto } from '../api/products'

/** Producto de ejemplo (datos ficticios) para los tests. */
export function producto(over: Partial<Producto> = {}): Producto {
  return {
    codigo: '1001', nombre: 'Queso cremoso', marca: 'La Serenisima', descripcion: null, categoria: 'Lacteos', tipo: 'unitario',
    precio: 1500, precio_100g: null, precio_250g: null, precio_costo: null, stock: 10, es_oferta: false, ultimo_ingreso: null,
    ...over,
  }
}

export const SUGERIDOS: Producto[] = [
  producto({ codigo: '1001', nombre: 'Queso cremoso' }),
  producto({ codigo: '1002', nombre: 'Queso cremoso light', marca: 'Sancor' }),
  producto({ codigo: '1003', nombre: 'Queso crema', marca: 'Casancrem' }),
]
