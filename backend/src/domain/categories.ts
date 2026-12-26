/**
 * Categorías de productos y tipo de venta.
 *
 * El tipo (pesable / unitario) se elige al cargar el producto y es independiente de la categoría: hay Panificados
 * pesables y unitarios, Fiambres pesables y unitarios, etc. La categoría solo decide CÓMO se cobra un pesable:
 * en las de `tramos` (hoy solo Fiambres) por precio cada 100 g, con descuento desde 250 g; en las demás, por kilo.
 */
import { normalizeKey } from './normalize.js'

export type Kind = 'pesable' | 'unitario'

export interface Category {
  id: number
  nombre: string
  /** true = sus productos pesables se cobran por tramos (precio cada 100 g, con un precio menor desde 250 g); false = precio por kilo. */
  tramos: boolean
}

/** Categorías indexadas por nombre normalizado (sin tildes/mayúsculas): así "lácteos", "LACTEOS" y "Lacteos" son la misma. */
export type CategoryIndex = ReadonlyMap<string, Category>

export const indexCategories = (list: Category[]): CategoryIndex => new Map(list.map((c) => [normalizeKey(c.nombre), c]))

/** Busca una categoría por el nombre escrito por el usuario. */
export const findCategory = (index: CategoryIndex, name: unknown): Category | undefined =>
  typeof name === 'string' ? index.get(normalizeKey(name)) : undefined

/** "pesable" / "unitario" escrito por el usuario (sin importar mayúsculas ni tildes); `null` si no es ninguno. */
export function parseKind(value: unknown): Kind | null {
  const key = typeof value === 'string' ? normalizeKey(value) : ''
  return key === 'pesable' || key === 'unitario' ? key : null
}

/**
 * Qué precios lleva un producto: `'tiers'` = `precio_100g` + `precio_250g` (pesable de una categoría por tramos);
 * `'single'` = solo `precio` (por unidad en un unitario, por kilo en un pesable sin tramos). `null` si todavía no se puede saber.
 */
export function priceShape(kind: Kind | null, category: Category | undefined): 'tiers' | 'single' | null {
  if (kind === 'unitario') return 'single'
  if (kind === 'pesable' && category) return category.tramos ? 'tiers' : 'single'
  return null
}
