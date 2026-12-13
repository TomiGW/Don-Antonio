/** Acceso a datos de categorías de productos. Solo SQL: las reglas viven en `service.ts`. */
import type { Queryable } from '../../db/db.js'
import type { Category } from '../../domain/categories.js'
import { normalizeKey } from '../../domain/normalize.js'

interface CategoryRow { id: string | number; name: string; is_weighable: boolean }

const toCategory = (r: CategoryRow): Category => ({ id: Number(r.id), nombre: r.name, pesable: r.is_weighable })

/** Todas las categorías, en orden de creación (las originales primero, las nuevas al final). */
export async function listCategories(q: Queryable): Promise<Category[]> {
  const r = await q.query<CategoryRow>('SELECT id, name, is_weighable FROM categories ORDER BY id')
  return r.rows.map(toCategory)
}

/** Crea una categoría por unidad (las pesables son solo las definidas en la migración). Lanza 23505 si el nombre ya existe. */
export async function insertCategory(q: Queryable, name: string): Promise<Category> {
  const r = await q.query<CategoryRow>(
    'INSERT INTO categories (name, name_key) VALUES ($1, $2) RETURNING id, name, is_weighable', [name, normalizeKey(name)])
  return toCategory(r.rows[0]!)
}
