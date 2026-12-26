import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { migrate } from '../../src/db/migrate.js'
import { createPgliteDb } from '../helpers/pglite.js'

const dir = new URL('../../src/db/migrations/', import.meta.url)
const sql = (name: string) => readFileSync(new URL(name, dir), 'utf8')
const COLUMNS = ['piece_weight_kg', 'waste_pct', 'margin_kg_pct', 'margin_lt250_pct', 'margin_gte250_pct']

describe('migración 006 (datos de pieza)', () => {
  it('sobre datos existentes no modifica nada, deja las columnas en NULL y aplica los CHECK', async () => {
    const db = await createPgliteDb()
    for (const f of readdirSync(dir).filter((n) => n < '006').sort()) await db.exec(sql(f))
    await db.exec(`
      INSERT INTO products (code,name,brand,name_key,brand_key,kind,price_unit,price_100g,price_250g,cost_price,stock,category_id)
        VALUES ('P-1','Queso','M','queso','m','unitario',1500,NULL,NULL,900.50,5,2),
               ('P-2','Jamon','M','jamon','m','pesable',NULL,888.89,722.22,20000,3,1),
               ('P-3','Pan','M','pan','m','pesable',3250,NULL,NULL,NULL,0,3);
      INSERT INTO stock_entries (product_id, delta, unit_cost, source) SELECT id, stock, cost_price, 'manual' FROM products WHERE stock > 0;`)
    const snapshot = async () => ({
      products: (await db.query('SELECT code,price_unit,price_100g,price_250g,cost_price,stock,updated_at FROM products ORDER BY code')).rows,
      ledger: (await db.query('SELECT * FROM stock_entries ORDER BY id')).rows,
    })
    const before = await snapshot()

    await db.exec(sql('006_piece_pricing.sql'))

    expect(await snapshot()).toEqual(before)
    const rows = (await db.query(`SELECT ${COLUMNS.join(',')} FROM products`)).rows
    for (const row of rows) expect(Object.values(row)).toEqual([null, null, null, null, null])

    const bad: [string, number][] = [
      ['piece_weight_kg', 0], ['piece_weight_kg', -1], ['waste_pct', 100], ['waste_pct', -0.01],
      ['margin_kg_pct', -1], ['margin_lt250_pct', -1], ['margin_gte250_pct', -1], ['margin_kg_pct', 10000],
    ]
    for (const [column, value] of bad) {
      await expect(db.query(`UPDATE products SET ${column}=$1 WHERE code='P-2'`, [value]), `${column}=${value}`).rejects.toThrow()
    }
    await db.exec(`UPDATE products SET piece_weight_kg=0.001, waste_pct=99.99, margin_kg_pct=9999.99, margin_lt250_pct=0, margin_gte250_pct=0 WHERE code='P-2'`)
    await db.close()
  })

  it('el runner la registra y una segunda corrida no la reaplica', async () => {
    const db = await createPgliteDb()
    await migrate(db)
    await migrate(db)
    const cols = await db.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name='products' AND column_name = ANY($1::text[])`, [COLUMNS])
    expect((cols.rows[0] as { n: number }).n).toBe(5)
    await db.close()
  })
})
