import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createPgliteDb } from '../helpers/pglite.js'

const dir = new URL('../../src/db/migrations/', import.meta.url)
const migration = (name: string) => readFileSync(new URL(name, dir), 'utf8')

describe('migración 004 (pesables con precio por kilo)', () => {
  it('conserva los datos y la restricción de precios acepta pesables por kilo pero no mezclas', async () => {
    const db = await createPgliteDb()
    for (const f of readdirSync(dir).filter((n) => n < '004').sort()) await db.exec(migration(f))
    await db.exec(`
      INSERT INTO products (code,name,brand,name_key,brand_key,kind,price_100g,price_250g,cost_price)
        VALUES ('P-1','Jamón','Paladini','jamon','paladini','pesable',800,1900,500);`)
    await db.exec(migration('004_weight_pricing.sql'))

    expect((await db.query('SELECT name FROM categories WHERE tiered_pricing')).rows).toEqual([{ name: 'Fiambres' }])
    const insert = (code: string, kind: string, unit: string, p100: string, p250: string) => db.exec(
      `INSERT INTO products (code,name,brand,name_key,brand_key,kind,price_unit,price_100g,price_250g,cost_price)
       VALUES ('${code}','n${code}','b','n${code}','b','${kind}',${unit},${p100},${p250},1)`)
    await insert('P-2', 'pesable', '4500', 'NULL', 'NULL')            // pesable por kilo
    await insert('P-3', 'unitario', '100', 'NULL', 'NULL')
    await expect(insert('P-4', 'unitario', 'NULL', '1', '2')).rejects.toThrow() // unitario con tramos
    await expect(insert('P-5', 'pesable', '10', '1', '2')).rejects.toThrow()    // mezcla de precios
    await expect(insert('P-6', 'pesable', 'NULL', '1', 'NULL')).rejects.toThrow() // tramos incompletos
    await db.close()
  })
})
