import { readdirSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Db } from './db.js'

const dir = join(dirname(fileURLToPath(import.meta.url)), 'migrations')

/**
 * Aplica en orden alfabético los `.sql` de `migrations/` que todavía no estén en `schema_migrations`.
 * Cada migración corre en su propia transacción. Devuelve los nombres aplicados.
 */
export async function migrate(db: Db): Promise<string[]> {
  await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`)
  const done = new Set((await db.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name))
  const applied: string[] = []
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(file)) continue
    const sql = readFileSync(join(dir, file), 'utf8')
    await db.tx(async (q) => {
      await q.exec(sql)
      await q.query('INSERT INTO schema_migrations(name) VALUES ($1)', [file])
    })
    applied.push(file)
  }
  return applied
}
