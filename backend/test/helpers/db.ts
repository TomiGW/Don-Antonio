import type { Db } from '../../src/db/db.js'
import { migrate } from '../../src/db/migrate.js'

/**
 * DB de tests. Si TEST_DATABASE_URL está definida se usa Postgres real (aislado en un schema propio);
 * si no, PGlite (Postgres real compilado a WASM, en memoria) para poder correr sin Docker.
 */
export async function createTestDb(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL
  let db: Db
  if (url) {
    const { createPgDb } = await import('../../src/db/pg.js')
    db = await createPgDb(url, { schema: `t_${process.pid}_${Date.now()}` })
  } else {
    const { createPgliteDb } = await import('./pglite.js')
    db = await createPgliteDb()
  }
  await migrate(db)
  return db
}
