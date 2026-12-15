/** Acceso a datos de categorías de productos. Solo SQL: las reglas viven en `service.ts`. */
import type { Queryable } from '../../db/db.js'
import type { Category } from '../../domain/categories.js'
import { normalizeKey } from '../../domain/normalize.js'

interface CategoryRow { id: string | number; name: string; tiered_pricing: boolean }

const toCategory = (r: CategoryRow): Category => ({ id: Number(r.id), nombre: r.name, tramos: r.tiered_pricing })

/** Todas las categorías, en orden de creación (las originales primero, las nuevas al final). */
export async function listCategories(q: Queryable): Promise<Category[]> {
  const r = await q.query<CategoryRow>('SELECT id, name, tiered_pricing FROM categories ORDER BY id')
  return r.rows.map(toCategory)
}

/** Crea una categoría (sin precio por tramos: sus pesables se cobran por kilo). Lanza 23505 si el nombre ya existe. */
export async function insertCategory(q: Queryable, name: string): Promise<Category> {
  const r = await q.query<CategoryRow>(
    'INSERT INTO categories (name, name_key) VALUES ($1, $2) RETURNING id, name, tiered_pricing', [name, normalizeKey(name)])
  return toCategory(r.rows[0]!)
}
