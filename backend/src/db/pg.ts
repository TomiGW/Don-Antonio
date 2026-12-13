import pg from 'pg'
import type { Db, Queryable } from './db.js'

/** Implementación de `Db` sobre `pg` (Postgres). */
// Los NUMERIC/BIGINT se devuelven como string para no perder precisión; los repos los convierten.
export function createPgPool(url: string, opts: { schema?: string; max?: number } = {}) {
  return new pg.Pool({
    connectionString: url,
    max: opts.max ?? 10,
    idleTimeoutMillis: 30_000,
    statement_timeout: 30_000,
    ...(opts.schema ? { options: `-c search_path=${opts.schema}` } : {}),
  })
}

/** Crea el pool de conexiones. `schema` aísla las tablas en un schema propio (lo usan los tests contra Postgres real). */
export async function createPgDb(url: string, opts: { schema?: string; max?: number } = {}): Promise<Db> {
  if (opts.schema) {
    if (!/^[a-z0-9_]+$/i.test(opts.schema)) throw new Error('schema inválido')
    const admin = new pg.Pool({ connectionString: url, max: 1 })
    await admin.query(`CREATE SCHEMA IF NOT EXISTS ${opts.schema}`)
    await admin.end()
  }
  const pool = createPgPool(url, opts)
  const wrap = (c: pg.Pool | pg.PoolClient): Queryable => ({
    async query(sql, params) {
      const r = await c.query(sql, params as any[])
      return { rows: r.rows, rowCount: r.rowCount ?? 0 }
    },
    async exec(sql) { await c.query(sql) },
  })
  return {
    ...wrap(pool),
    async tx(fn) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const out = await fn(wrap(client))
        await client.query('COMMIT')
        return out
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {})
        throw e
      } finally {
        client.release()
      }
    },
    async close() { await pool.end() },
  }
}
