import { indexCategories, type Category } from '../../src/domain/categories.js'

/** Categorías que trae la migración 002 (mismos ids y orden). `tramos`: sus pesables se cobran por 100 g / 250 g (solo Fiambres). */
export const SEED_CATEGORIES: Category[] = [
  { id: 1, nombre: 'Fiambres', tramos: true },
  { id: 2, nombre: 'Lacteos', tramos: false },
  { id: 3, nombre: 'Pastas', tramos: false },
  { id: 4, nombre: 'Conservar', tramos: false },
  { id: 5, nombre: 'Bebidas', tramos: false },
  { id: 6, nombre: 'Veganos', tramos: false },
]

export const SEED_INDEX = indexCategories(SEED_CATEGORIES)
/** Una categoría sin tramos y la de tramos, para armar productos de prueba. */
export const UNIT_CATEGORY = 'Lacteos'
export const WEIGHED_CATEGORY = 'Fiambres'
