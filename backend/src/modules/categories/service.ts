/** Reglas de negocio de las categorías: listado y alta de categorías nuevas (sin precio por tramos: los pesables se cobran por kilo). */
import type { Db } from '../../db/db.js'
import { isUniqueViolation } from '../../db/errors.js'
import { conflict, invalidField, missingField } from '../../errors.js'
import { parseCategoryName } from '../../domain/validation.js'
import { audit } from '../common/audit.js'
import * as repo from './repo.js'

const DUPLICATE_CATEGORY_MSG = 'Ya existe una categoría con ese nombre.'

export async function listCategories(db: Db) {
  return { items: await repo.listCategories(db) }
}

/** Alta de categoría. El nombre se compara sin tildes ni mayúsculas ("Lácteos" y "lacteos" son la misma). Queda disponible en el front y en la planilla. */
export async function createCategory(db: Db, actor: string, rawName: unknown) {
  if (rawName === undefined || rawName === null || (typeof rawName === 'string' && rawName.trim() === '')) throw missingField('nombre')
  const name = typeof rawName === 'string' ? parseCategoryName(rawName) : null // en la API el nombre tiene que ser texto (no un número)
  if (name === null) throw invalidField('nombre')
  try {
    return await db.tx(async (q) => {
      const category = await repo.insertCategory(q, name)
      await audit(q, actor, 'category.create', { categoria: category.nombre })
      return category
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict('DUPLICATE_CATEGORY', DUPLICATE_CATEGORY_MSG)
    throw e
  }
}
