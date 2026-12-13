/** Llamadas a la API de categorías de productos. */
import { api } from './client'

export interface Categoria {
  id: number
  nombre: string
  /** true = se vende por peso (precio por 100 gr y 250 gr); false = por unidad. Hoy solo Fiambres es pesable. */
  pesable: boolean
}

/** Categorías disponibles, en orden de creación. */
export const listCategories = () => api<{ items: Categoria[] }>('GET', '/categories')

/** Crea una categoría nueva (siempre por unidad). Queda disponible también en la planilla de carga masiva. */
export const createCategory = (nombre: string) => api<Categoria>('POST', '/categories', { nombre })
