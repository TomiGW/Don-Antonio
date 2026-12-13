/** Categorías de productos. La categoría define cómo se vende: las pesables (hoy solo Fiambres) por 100 g / 250 g; el resto por unidad. */
import { normalizeKey } from './normalize.js'

export interface Category {
  id: number
  nombre: string
  /** true = el producto se vende por peso (precio cada 100 g y 250 g); false = por unidad. */
  pesable: boolean
}

/** Categorías indexadas por nombre normalizado (sin tildes/mayúsculas): así "lácteos", "LACTEOS" y "Lacteos" son la misma. */
export type CategoryIndex = ReadonlyMap<string, Category>

export const indexCategories = (list: Category[]): CategoryIndex => new Map(list.map((c) => [normalizeKey(c.nombre), c]))

/** Busca una categoría por el nombre escrito por el usuario. */
export const findCategory = (index: CategoryIndex, name: unknown): Category | undefined =>
  typeof name === 'string' ? index.get(normalizeKey(name)) : undefined

/** Tipo de venta de un producto según su categoría. */
export const kindOf = (c: Pick<Category, 'pesable'>): 'pesable' | 'unitario' => (c.pesable ? 'pesable' : 'unitario')
