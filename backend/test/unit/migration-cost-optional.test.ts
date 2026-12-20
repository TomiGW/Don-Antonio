import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createPgliteDb } from '../helpers/pglite.js'

const dir = new URL('../../src/db/migrations/', import.meta.url)
const migration = (name: string) => readFileSync(new URL(name, dir), 'utf8')

describe('migración 005 (costo opcional)', () => {
  it('conserva los costos existentes, permite NULL y mantiene CHECK >= 0', async () => {
    const db = await createPgliteDb()
    for (const f of readdirSync(dir).filter((n) => n < '005').sort()) await db.exec(migration(f))
    await db.exec(`
      INSERT INTO products (code,name,brand,name_key,brand_key,kind,price_unit,cost_price,stock)
        VALUES ('P-1','Queso','M','queso','m','unitario',1500,900.50,5), ('P-2','Cero','M','cero','m','unitario',10,0,1);
      INSERT INTO stock_entries (product_id, delta, unit_cost, source)
        SELECT id, stock, cost_price, 'manual' FROM products;`)
    await expect(db.exec(`INSERT INTO products (code,name,brand,name_key,brand_key,kind,price_unit,cost_price) VALUES ('P-3','x','m','x','m','unitario',1,NULL)`)).rejects.toThrow()

    const file = readdirSync(dir).find((n) => n.startsWith('005_cost_optional'))
    expect(file, 'falta la migración 005_cost_optional.sql').toBeDefined()
    await db.exec(migration(file!))

    const costs = await db.query('SELECT code, cost_price FROM products ORDER BY code')
    expect(costs.rows.map((r: any) => [r.code, Number(r.cost_price)])).toEqual([['P-1', 900.5], ['P-2', 0]])
    const ledger = await db.query('SELECT unit_cost FROM stock_entries ORDER BY id')
    expect(ledger.rows.map((r: any) => Number(r.unit_cost))).toEqual([900.5, 0])

    await db.exec(`INSERT INTO products (code,name,brand,name_key,brand_key,kind,price_unit,cost_price) VALUES ('P-3','x','m','x','m','unitario',1,NULL)`)
    await db.exec(`INSERT INTO stock_entries (product_id, delta, unit_cost, source) SELECT id, 1, NULL, 'manual' FROM products WHERE code='P-3'`)
    await expect(db.exec(`UPDATE products SET cost_price=-1 WHERE code='P-1'`)).rejects.toThrow()
    await expect(db.exec(`UPDATE stock_entries SET unit_cost=-1`)).rejects.toThrow()
    await db.close()
  })

  it('es idempotente respecto del runner: aplicarla sobre el esquema completo no rompe', async () => {
    const db = await createPgliteDb()
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) await db.exec(migration(f))
    await db.exec(`INSERT INTO products (code,name,brand,name_key,brand_key,kind,price_unit,cost_price) VALUES ('P-9','x','m','x','m','unitario',1,NULL)`)
    await db.close()
  })
})
