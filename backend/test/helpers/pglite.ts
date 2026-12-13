import { PGlite } from '@electric-sql/pglite'
import type { Db, Queryable } from '../../src/db/db.js'

function wrap(q: PGlite | { query: PGlite['query']; exec: PGlite['exec'] }): Queryable {
  return {
    async query(sql, params) {
      const r = await q.query(sql, params as any[])
      return { rows: r.rows as any[], rowCount: r.affectedRows ?? r.rows.length }
    },
    async exec(sql) { await q.exec(sql) },
  }
}

export async function createPgliteDb(): Promise<Db> {
  const pg = await PGlite.create()
  const base = wrap(pg)
  return {
    ...base,
    async tx(fn) {
      return pg.transaction(async (t) => fn(wrap(t as any)))
    },
    async close() { await pg.close() },
  }
}
