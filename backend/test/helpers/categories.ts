import { indexCategories, type Category } from '../../src/domain/categories.js'

/** Categorías que trae la migración 002 (mismos ids y orden). */
export const SEED_CATEGORIES: Category[] = [
  { id: 1, nombre: 'Fiambres', pesable: true },
  { id: 2, nombre: 'Lacteos', pesable: false },
  { id: 3, nombre: 'Pastas', pesable: false },
  { id: 4, nombre: 'Conservar', pesable: false },
  { id: 5, nombre: 'Bebidas', pesable: false },
  { id: 6, nombre: 'Veganos', pesable: false },
]

export const SEED_INDEX = indexCategories(SEED_CATEGORIES)
/** Una categoría por unidad y la pesable, para armar productos de prueba. */
export const UNIT_CATEGORY = 'Lacteos'
export const WEIGHED_CATEGORY = 'Fiambres'
