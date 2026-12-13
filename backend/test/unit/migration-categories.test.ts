import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createPgliteDb } from '../helpers/pglite.js'

const migration = (name: string) => readFileSync(new URL(`../../src/db/migrations/${name}`, import.meta.url), 'utf8')

describe('migración 002 (categorías)', () => {
  it('sobre una base con productos ya cargados: los pesables pasan a Fiambres y los unitarios quedan sin categoría', async () => {
    const db = await createPgliteDb()
    await db.exec(migration('001_init.sql'))
    await db.exec(`
      INSERT INTO products (code,name,brand,name_key,brand_key,kind,price_100g,price_250g,cost_price)
        VALUES ('P-1','Jamón','Paladini','jamon','paladini','pesable',800,1900,500);
      INSERT INTO products (code,name,brand,name_key,brand_key,kind,price_unit,cost_price)
        VALUES ('P-2','Queso','X','queso','x','unitario',1500,900);`)
    await db.exec(migration('002_categories.sql'))

    const rows = (await db.query(`SELECT p.code, c.name AS categoria, p.description FROM products p LEFT JOIN categories c ON c.id = p.category_id ORDER BY p.code`)).rows
    expect(rows).toEqual([{ code: 'P-1', categoria: 'Fiambres', description: null }, { code: 'P-2', categoria: null, description: null }])
    const cats = (await db.query('SELECT name, is_weighable FROM categories ORDER BY id')).rows
    expect(cats.map((c) => c.name)).toEqual(['Fiambres', 'Lacteos', 'Pastas', 'Conservar', 'Bebidas', 'Veganos'])
    expect(cats.filter((c) => c.is_weighable).map((c) => c.name)).toEqual(['Fiambres'])
    await db.close()
  })
})
