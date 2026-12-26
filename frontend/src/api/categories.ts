/** Llamadas a la API de categorías de productos. */
import { api } from './client'

export interface Categoria {
  id: number
  nombre: string
  /** true = sus productos pesables se cobran por tramos (precio por 100 gr, con descuento desde 250 gr; hoy solo Fiambres); false = por kilo. */
  tramos: boolean
}

/** Categorías disponibles, en orden de creación. */
export const listCategories = () => api<{ items: Categoria[] }>('GET', '/categories')

/** Crea una categoría nueva (sus pesables se cobran por kilo). Queda disponible también en la planilla de carga masiva. */
export const createCategory = (nombre: string) => api<Categoria>('POST', '/categories', { nombre })
