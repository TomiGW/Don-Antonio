import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import type { Db } from '../../src/db/db.js'
import { buildAuthedApp } from '../helpers/auth.js'
import { resetDb } from '../helpers/reset.js'

const unit = (o: Record<string, unknown> = {}) => ({
  nombre: 'Queso cremoso', marca: 'La Serenísima', categoria: 'Lacteos', tipo: 'unitario', descripcion: 'Queso para untar 300 g', precio: 1500, precio_costo: 900, cantidad: 10, ...o,
})
const peso = (o: Record<string, unknown> = {}) => ({
  nombre: 'Jamón cocido', marca: 'Paladini', categoria: 'Fiambres', tipo: 'pesable', precio_100g: 800, precio_250g: 1900, precio_costo: 5000, cantidad: 3, ...o,
})

describe('productos', () => {
  let app: FastifyInstance, db: Db, auth: Record<string, string>
  beforeAll(async () => { ({ app, db, auth } = await buildAuthedApp({ loginRateLimitMax: 1000 })) })
  afterAll(async () => { await app.close() })
  beforeEach(async () => { await resetDb(db) })

  const post = (payload: unknown, headers = auth) => app.inject({ method: 'POST', url: '/api/v1/products', payload: payload as any, headers })
  const row = async (code: string) => (await db.query('SELECT * FROM products WHERE code=$1', [code])).rows[0]
  const entries = async (code: string) => (await db.query(
    'SELECT e.* FROM stock_entries e JOIN products p ON p.id=e.product_id WHERE p.code=$1 ORDER BY e.id', [code])).rows
  const sumDelta = async (code: string) => Number((await db.query(
    'SELECT COALESCE(SUM(e.delta),0) s FROM stock_entries e JOIN products p ON p.id=e.product_id WHERE p.code=$1', [code])).rows[0].s)

  describe('POST /products (carga manual)', () => {
    it('exige autenticación', async () => { expect((await post(unit(), {})).statusCode).toBe(401) })

    it('crea un unitario con código autogenerado y deja el ingreso en el libro de stock', async () => {
      const res = await post(unit())
      expect(res.statusCode).toBe(200)
      const { codigo, accion, stock } = res.json()
      expect(codigo).toMatch(/^P-\d{6}$/)
      expect(accion).toBe('created')
      expect(stock).toBe(10)
      const p = await row(codigo)
      expect(p).toMatchObject({ name: 'Queso cremoso', brand: 'La Serenísima', kind: 'unitario', stock: 10, is_offer: false, description: 'Queso para untar 300 g' })
      expect(p.category_id).toBe(2) // Lacteos
      expect(Number(p.price_unit)).toBe(1500)
      expect(p.price_100g).toBeNull()
      expect(p.last_entry_at).not.toBeNull()
      const e = await entries(codigo)
      expect(e).toHaveLength(1)
      expect(e[0]).toMatchObject({ delta: 10, source: 'manual' })
      expect(Number(e[0].unit_cost)).toBe(900)
    })

    it('crea un pesable con sus dos precios', async () => {
      const { codigo } = (await post(peso())).json()
      const p = await row(codigo)
      expect(p.kind).toBe('pesable')
      expect(p.price_unit).toBeNull()
      expect([Number(p.price_100g), Number(p.price_250g)]).toEqual([800, 1900])
    })

    it('genera códigos distintos y consecutivos', async () => {
      const a = (await post(unit({ nombre: 'A' }))).json().codigo
      const b = (await post(unit({ nombre: 'B' }))).json().codigo
      expect([a, b]).toEqual(['P-000001', 'P-000002'])
    })

    it('cantidad 0 crea el producto sin ingreso ni fecha de último ingreso', async () => {
      const { codigo } = (await post(unit({ cantidad: 0 }))).json()
      expect((await row(codigo)).stock).toBe(0)
      expect((await row(codigo)).last_entry_at).toBeNull()
      expect(await entries(codigo)).toHaveLength(0)
    })

    it('dato faltante ⇒ 400 con el mensaje del documento', async () => {
      const res = await post(unit({ nombre: undefined }))
      expect(res.statusCode).toBe(400)
      expect(res.json().error.message).toBe("Falta cargar el siguiente dato: 'nombre'.")
      expect(res.json().error.details).toEqual([{ field: 'nombre', code: 'MISSING', message: "Falta cargar el siguiente dato: 'nombre'." }])
    })

    it('valor incorrecto ⇒ 400 con el mensaje del documento y no escribe nada', async () => {
      const res = await post(unit({ precio: -5, cantidad: 1.5 }))
      expect(res.statusCode).toBe(400)
      expect(res.json().error.details.map((d: any) => d.message)).toEqual([
        "El valor cargado en 'precio' es incorrecto.", "El valor cargado en 'cantidad' es incorrecto."])
      expect((await db.query('SELECT count(*)::int c FROM products')).rows[0].c).toBe(0)
    })

    it('el tipo se elige y se combina con cualquier categoría (pesable o unitario)', async () => {
      const cases: [string, string, Record<string, unknown>][] = [
        ['Fiambres', 'unitario', { precio: 700 }],
        ['Fiambres', 'pesable', { precio_100g: 800, precio_250g: 1900 }],
        ['Lacteos', 'unitario', { precio: 1500 }],
        ['Lacteos', 'pesable', { precio: 4000 }],
        ['Bebidas', 'pesable', { precio: 900 }],
      ]
      for (const [i, [categoria, tipo, precios]] of cases.entries()) {
        const body = { ...unit({ nombre: `P${i}`, categoria, tipo, precio: undefined }), ...precios }
        const res = await post(body)
        expect(res.statusCode, `${categoria} ${tipo}`).toBe(200)
        expect(await row(res.json().codigo)).toMatchObject({ kind: tipo })
      }
    })

    it('pesable de una categoría sin tramos: "precio" es el precio por kilo (y no admite precios por 100/250 g)', async () => {
      const { codigo } = (await post(unit({ tipo: 'pesable', precio: 4500 }))).json()
      const p = await row(codigo)
      expect(p).toMatchObject({ kind: 'pesable', price_100g: null, price_250g: null })
      expect(Number(p.price_unit)).toBe(4500)
      expect((await post(unit({ nombre: 'X', tipo: 'pesable', precio: undefined, precio_100g: 8, precio_250g: 19 }))).statusCode).toBe(400)
    })

    it('tipo: obligatorio y solo "pesable" o "unitario"', async () => {
      const missing = await post(unit({ tipo: undefined }))
      expect(missing.statusCode).toBe(400)
      expect(missing.json().error.message).toBe("Falta cargar el siguiente dato: 'tipo'.")
      expect((await post(unit({ tipo: 'granel' }))).json().error.message).toBe("El valor cargado en 'tipo' es incorrecto.")
      expect((await post(unit({ nombre: 'Otro', tipo: 'UNITARIO' }))).statusCode).toBe(200)
    })

    it('categoría: obligatoria y tiene que existir (sin importar tildes ni mayúsculas)', async () => {
      const missing = await post(unit({ categoria: undefined }))
      expect(missing.statusCode).toBe(400)
      expect(missing.json().error.message).toBe("Falta cargar el siguiente dato: 'categoria'.")
      const unknown = await post(unit({ categoria: 'Ferretería' }))
      expect(unknown.statusCode).toBe(400)
      expect(unknown.json().error.message).toBe("El valor cargado en 'categoria' es incorrecto.")
      expect((await post(unit({ nombre: 'Otro', categoria: 'LÁCTEOS' }))).statusCode).toBe(200)
    })

    it('un fiambre pesable exige los precios por 100/250 g y rechaza "precio"; un fiambre unitario o cualquier otro producto, al revés', async () => {
      expect((await post(peso({ precio_100g: undefined }))).statusCode).toBe(400)
      expect((await post(peso({ precio: 10 }))).statusCode).toBe(400)
      expect((await post(peso({ nombre: 'Fiambre unitario', tipo: 'unitario' }))).statusCode).toBe(400) // trae precios por tramos
      expect((await post(unit({ categoria: 'Bebidas', precio: undefined, precio_100g: 8, precio_250g: 19 }))).statusCode).toBe(400)
    })

    it('la descripción es opcional', async () => {
      const { codigo } = (await post(unit({ descripcion: undefined }))).json()
      expect((await row(codigo)).description).toBeNull()
      expect((await post(unit({ nombre: 'Z', descripcion: 'a\u0000b' }))).statusCode).toBe(400)
    })

    it('rechaza campos desconocidos (incluido stock) y tipos mal formados', async () => {
      expect((await post(unit({ stock: 999 }))).statusCode).toBe(400)
      expect((await post(unit({ id: 1 }))).statusCode).toBe(400)
      expect((await post(unit({ nombre: { $ne: 1 } }))).statusCode).toBe(400)
    })

    it('mismo nombre y marca (sin importar mayúsculas/tildes) ⇒ 409 salvo oferta', async () => {
      await post(unit())
      const dup = await post(unit({ nombre: 'QUESO CREMOSO', marca: 'la serenisima' }))
      expect(dup.statusCode).toBe(409)
      expect(dup.json().error.code).toBe('DUPLICATE_PRODUCT')
      expect((await post(unit({ es_oferta: true }))).statusCode).toBe(200)
      expect((await post(unit({ es_oferta: true }))).statusCode).toBe(200)
    })

    it('con código de un producto existente: actualiza datos y SUMA la cantidad', async () => {
      const { codigo } = (await post(unit())).json()
      const res = await post(unit({ codigo, precio: 1700, precio_costo: 1000, cantidad: 5, distribuidor: 'Sur' }))
      expect(res.statusCode).toBe(200)
      expect(res.json()).toMatchObject({ codigo, accion: 'stock_added', stock: 15 })
      const p = await row(codigo)
      expect(p.stock).toBe(15)
      expect([Number(p.price_unit), Number(p.cost_price)]).toEqual([1700, 1000])
      expect(await entries(codigo)).toHaveLength(2)
      expect(await sumDelta(codigo)).toBe(15)
    })

    it('con código existente y cantidad 0 solo edita (accion updated, sin nuevo ingreso)', async () => {
      const { codigo } = (await post(unit())).json()
      const res = await post(unit({ codigo, precio: 1800, cantidad: 0 }))
      expect(res.json()).toMatchObject({ accion: 'updated', stock: 10 })
      expect(await entries(codigo)).toHaveLength(1)
    })

    it('código inexistente ⇒ 404', async () => {
      const res = await post(unit({ codigo: 'NOEXISTE' }))
      expect(res.statusCode).toBe(404)
    })

    it('permite cambiar a una categoría pesable un producto existente al sumar stock', async () => {
      const { codigo } = (await post(unit())).json()
      const res = await post(peso({ codigo, nombre: 'Queso cremoso', marca: 'La Serenísima', cantidad: 2 }))
      expect(res.statusCode).toBe(200)
      const p = await row(codigo)
      expect(p.kind).toBe('pesable')
      expect(p.price_unit).toBeNull()
    })

    it('registra el distribuidor una sola vez (sin distinguir mayúsculas/tildes)', async () => {
      await post(unit({ nombre: 'A', distribuidor: 'Distribuídora Sur' }))
      await post(unit({ nombre: 'B', distribuidor: 'distribuidora sur' }))
      expect((await db.query('SELECT count(*)::int c FROM distributors')).rows[0].c).toBe(1)
      expect((await db.query('SELECT count(*)::int c FROM stock_entries WHERE distributor_id IS NOT NULL')).rows[0].c).toBe(2)
    })

    it('cargas concurrentes sobre el mismo producto no pierden stock', async () => {
      const { codigo } = (await post(unit({ cantidad: 0 }))).json()
      const results = await Promise.all(Array.from({ length: 10 }, () => post(unit({ codigo, cantidad: 1 }))))
      expect(results.every((r) => r.statusCode === 200)).toBe(true)
      expect((await row(codigo)).stock).toBe(10)
      expect(await sumDelta(codigo)).toBe(10)
    })

    it('guarda payloads de inyección SQL como texto inerte', async () => {
      const evil = "x'); DROP TABLE products;--"
      const res = await post(unit({ nombre: 'Seguro', marca: evil.replace(/^x/, 'y'), distribuidor: 'a\'b' }))
      expect(res.statusCode).toBe(200)
      expect((await db.query('SELECT count(*)::int c FROM products')).rows[0].c).toBe(1)
    })

    it('deja registro de auditoría', async () => {
      const { codigo } = (await post(unit())).json()
      const a = (await db.query('SELECT * FROM audit_log')).rows
      expect(a).toHaveLength(1)
      expect(a[0]).toMatchObject({ actor: 'admin', action: 'product.create' })
      expect(a[0].detail.codigo).toBe(codigo)
    })
  })

  describe('GET /products/suggest', () => {
    const suggest = (q: string, headers = auth) => app.inject({ method: 'GET', url: `/api/v1/products/suggest?q=${encodeURIComponent(q)}`, headers })
    beforeEach(async () => {
      await post(unit({ nombre: 'Jamón cocido', marca: 'A' }))
      await post(unit({ nombre: 'Jamón crudo', marca: 'B' }))
      await post(unit({ nombre: 'Queso 100% vacuno', marca: 'C' }))
    })

    it('exige autenticación y q', async () => {
      expect((await suggest('ja', {})).statusCode).toBe(401)
      expect((await app.inject({ method: 'GET', url: '/api/v1/products/suggest', headers: auth })).statusCode).toBe(400)
    })
    it('busca por nombre sin importar tildes ni mayúsculas y devuelve datos para precargar el formulario', async () => {
      const res = await suggest('JAMON')
      expect(res.statusCode).toBe(200)
      const items = res.json().items
      expect(items.map((i: any) => i.nombre).sort()).toEqual(['Jamón cocido', 'Jamón crudo'])
      expect(items[0]).toMatchObject({ codigo: expect.stringMatching(/^P-/), marca: expect.any(String), categoria: 'Lacteos', descripcion: 'Queso para untar 300 g', tipo: 'unitario', stock: 10, precio: 1500, precio_costo: 900, es_oferta: false })
    })
    it('busca por código', async () => {
      expect((await suggest('p-000002')).json().items.map((i: any) => i.nombre)).toEqual(['Jamón crudo'])
    })
    it('trata % y _ como texto literal', async () => {
      expect((await suggest('100%')).json().items).toHaveLength(1)
      expect((await suggest('%')).json().items).toHaveLength(1)
      expect((await suggest('_')).json().items).toHaveLength(0)
    })
    it('limita a 10 resultados y no incluye eliminados', async () => {
      for (let i = 0; i < 12; i++) await post(unit({ nombre: `Galleta ${i}`, marca: 'G' }))
      expect((await suggest('galleta')).json().items).toHaveLength(10)
      await app.inject({ method: 'DELETE', url: '/api/v1/products', payload: { codes: ['P-000002'] }, headers: auth })
      expect((await suggest('crudo')).json().items).toHaveLength(0)
    })
  })

  describe('PATCH /products/:code', () => {
    const patch = (code: string, payload: unknown, headers = auth) => app.inject({ method: 'PATCH', url: `/api/v1/products/${code}`, payload: payload as any, headers })
    let codigo: string
    beforeEach(async () => { codigo = (await post(unit())).json().codigo })

    it('exige autenticación', async () => { expect((await patch(codigo, { nombre: 'X' }, {})).statusCode).toBe(401) })
    it('edita campos y responde 200 con el código', async () => {
      const res = await patch(codigo, { nombre: 'Queso sardo', precio: 2000, es_oferta: true })
      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({ codigo })
      const p = await row(codigo)
      expect([p.name, Number(p.price_unit), p.is_offer, p.stock]).toEqual(['Queso sardo', 2000, true, 10])
    })
    it('no permite tocar stock, código ni campos extra', async () => {
      for (const body of [{ stock: 1 }, { codigo: 'X' }, { cantidad: 1 }, { deleted_at: null }]) {
        expect((await patch(codigo, body)).statusCode).toBe(400)
      }
    })
    it('body vacío ⇒ 400; código inexistente ⇒ 404; valor inválido ⇒ 400', async () => {
      expect((await patch(codigo, {})).statusCode).toBe(400)
      expect((await patch('P-999999', { nombre: 'X' })).statusCode).toBe(404)
      const bad = await patch(codigo, { precio: 'abc' })
      expect(bad.statusCode).toBe(400)
      expect(bad.json().error.message).toBe("El valor cargado en 'precio' es incorrecto.")
    })
    it('pasar de unitario a pesable exige un precio nuevo (el de unidad no vale como precio por kilo)', async () => {
      expect((await patch(codigo, { tipo: 'pesable' })).statusCode).toBe(400)
      expect((await patch(codigo, { tipo: 'pesable', precio: 4000 })).statusCode).toBe(200)
      const p = await row(codigo)
      expect(p).toMatchObject({ kind: 'pesable', category_id: 2, price_100g: null })
      expect(Number(p.price_unit)).toBe(4000)
    })
    it('un unitario pasa a Fiambres sin cambiar de precio, pero un pesable por kilo que pasa a Fiambres exige los tramos', async () => {
      expect((await patch(codigo, { categoria: 'Fiambres' })).statusCode).toBe(200) // Fiambres unitario: sigue usando "precio"
      expect(await row(codigo)).toMatchObject({ kind: 'unitario', category_id: 1 })
      await patch(codigo, { tipo: 'pesable', precio: 4000 }) // Fiambres pesable por kilo no existe: pide tramos
      expect((await patch(codigo, { tipo: 'pesable' })).statusCode).toBe(400)
      const ok = await patch(codigo, { tipo: 'pesable', precio_100g: 100, precio_250g: 220 })
      expect(ok.statusCode).toBe(200)
      expect(await row(codigo)).toMatchObject({ kind: 'pesable', price_unit: null, category_id: 1 })
    })
    it('pasar un fiambre pesable a otra categoría exige el precio por kilo; a unitario, el precio por unidad', async () => {
      const f = (await post(peso({ nombre: 'Salame' }))).json().codigo
      expect((await patch(f, { categoria: 'Pastas' })).statusCode).toBe(400)
      expect((await patch(f, { categoria: 'Pastas', precio: 900 })).statusCode).toBe(200)
      expect(await row(f)).toMatchObject({ kind: 'pesable', price_100g: null, price_250g: null, category_id: 3 })
      expect((await patch(f, { tipo: 'unitario' })).statusCode).toBe(400)
      expect((await patch(f, { tipo: 'unitario', precio: 950 })).statusCode).toBe(200)
      expect(await row(f)).toMatchObject({ kind: 'unitario', category_id: 3 })
    })
    it('cambiar entre categorías por unidad conserva el precio; la descripción se edita y se puede quitar', async () => {
      expect((await patch(codigo, { categoria: 'Bebidas', descripcion: 'Nueva descripción' })).statusCode).toBe(200)
      expect(await row(codigo)).toMatchObject({ kind: 'unitario', category_id: 5, description: 'Nueva descripción' })
      expect(Number((await row(codigo)).price_unit)).toBe(1500)
      expect((await patch(codigo, { descripcion: null })).statusCode).toBe(200)
      expect((await row(codigo)).description).toBeNull()
    })
    it('un tipo o una categoría inexistentes ⇒ 400', async () => {
      expect((await patch(codigo, { tipo: 'granel' })).statusCode).toBe(400)
      expect((await patch(codigo, { categoria: 'Ferretería' })).statusCode).toBe(400)
    })
    it('un producto viejo sin categoría exige elegirla al editarlo', async () => {
      await db.query('UPDATE products SET category_id = NULL WHERE code = $1', [codigo])
      expect((await patch(codigo, { nombre: 'Queso sardo' })).statusCode).toBe(400)
      expect((await patch(codigo, { nombre: 'Queso sardo', categoria: 'Lacteos' })).statusCode).toBe(200)
    })
    it('nombre+marca que choca con otro producto ⇒ 409', async () => {
      await post(unit({ nombre: 'Otro', marca: 'M' }))
      expect((await patch(codigo, { nombre: 'otro', marca: 'm' })).statusCode).toBe(409)
    })
    it('código con formato inseguro ⇒ 400', async () => {
      expect((await patch("a'b", { nombre: 'X' })).statusCode).toBe(400)
    })
  })

  describe('PATCH /products/:code/stock (ajuste manual)', () => {
    const adjust = (code: string, payload: unknown) => app.inject({ method: 'PATCH', url: `/api/v1/products/${code}/stock`, payload: payload as any, headers: auth })
    it('pesable: fija el stock absoluto y registra un movimiento adjustment', async () => {
      const { codigo } = (await post(peso({ cantidad: 5 }))).json()
      const res = await adjust(codigo, { stock: 2 })
      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({ codigo, stock: 2 })
      const e = await entries(codigo)
      expect(e.at(-1)).toMatchObject({ source: 'adjustment', delta: -3 })
      expect(await sumDelta(codigo)).toBe(2)
    })
    it('pesable: ajustar al mismo valor no genera movimiento', async () => {
      const { codigo } = (await post(peso({ cantidad: 5 }))).json()
      await adjust(codigo, { stock: 5 })
      expect(await entries(codigo)).toHaveLength(1)
    })
    it('unitario: también fija el stock absoluto y registra un movimiento adjustment', async () => {
      const { codigo } = (await post(unit())).json()
      const res = await adjust(codigo, { stock: 1 })
      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({ codigo, stock: 1 })
      expect((await row(codigo)).stock).toBe(1)
      expect((await entries(codigo)).at(-1)).toMatchObject({ source: 'adjustment', delta: -9 })
      expect(await sumDelta(codigo)).toBe(1)
    })
    it('valores inválidos ⇒ 400; inexistente ⇒ 404', async () => {
      const { codigo } = (await post(peso())).json()
      for (const stock of [-1, 1.5, 'x', null]) expect((await adjust(codigo, { stock })).statusCode).toBe(400)
      expect((await adjust(codigo, {})).statusCode).toBe(400)
      expect((await adjust('P-999999', { stock: 1 })).statusCode).toBe(404)
    })
  })

  describe('DELETE /products', () => {
    const del = (payload: unknown, headers = auth) => app.inject({ method: 'DELETE', url: '/api/v1/products', payload: payload as any, headers })
    it('exige autenticación', async () => { expect((await del({ codes: ['P-000001'] }, {})).statusCode).toBe(401) })
    it('elimina uno o varios (borrado lógico) y conserva el historial', async () => {
      const a = (await post(unit({ nombre: 'A' }))).json().codigo
      const b = (await post(unit({ nombre: 'B' }))).json().codigo
      const res = await del({ codes: [a, b] })
      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({ deleted: [a, b], warnings: [] })
      expect((await row(a)).deleted_at).not.toBeNull()
      expect(await entries(a)).toHaveLength(1)
    })
    it('códigos inexistentes o ya eliminados ⇒ 200 con advertencia', async () => {
      const a = (await post(unit())).json().codigo
      await del({ codes: [a] })
      const res = await del({ codes: [a, 'P-999999'] })
      expect(res.statusCode).toBe(200)
      expect(res.json().deleted).toEqual([])
      expect(res.json().warnings.map((w: any) => w.codigo)).toEqual([a, 'P-999999'])
    })
    it('código con formato inseguro ⇒ 400 y no elimina nada', async () => {
      const a = (await post(unit())).json().codigo
      const res = await del({ codes: [a, "x'; DROP TABLE products;--"] })
      expect(res.statusCode).toBe(400)
      expect((await row(a)).deleted_at).toBeNull()
    })
    it('lista vacía, no-array, repetidos o más de 500 ⇒ 400 / se deduplican', async () => {
      expect((await del({ codes: [] })).statusCode).toBe(400)
      expect((await del({ codes: 'P-000001' })).statusCode).toBe(400)
      expect((await del({ codes: Array.from({ length: 501 }, (_, i) => `C${i}`) })).statusCode).toBe(400)
      const a = (await post(unit())).json().codigo
      expect((await del({ codes: [a, a, a.toLowerCase()] })).json().deleted).toEqual([a])
    })
    it('permite volver a cargar el mismo nombre tras eliminarlo', async () => {
      const a = (await post(unit())).json().codigo
      await del({ codes: [a] })
      expect((await post(unit())).statusCode).toBe(200)
    })
  })

  describe('GET /products (listado)', () => {
    const list = (qs = '', headers = auth) => app.inject({ method: 'GET', url: `/api/v1/products${qs}`, headers })

    it('exige autenticación', async () => { expect((await list('', {})).statusCode).toBe(401) })

    it('lista los productos activos con total y último ingreso, ordenados por nombre', async () => {
      await post(unit({ nombre: 'Queso' }))
      await post(peso({ nombre: 'Jamón' }))
      const res = await list()
      expect(res.statusCode).toBe(200)
      const { items, total } = res.json()
      expect(total).toBe(2)
      expect(items.map((i: any) => i.nombre)).toEqual(['Jamón', 'Queso'])
      expect(items[0]).toMatchObject({ categoria: 'Fiambres', tipo: 'pesable', precio_100g: 800, stock: 3 })
      expect(items[0].ultimo_ingreso).toEqual(expect.any(String))
    })

    it('no incluye productos eliminados', async () => {
      const a = (await post(unit())).json().codigo
      await app.inject({ method: 'DELETE', url: '/api/v1/products', payload: { codes: [a] }, headers: auth })
      expect(await list().then((r) => r.json())).toMatchObject({ items: [], total: 0 })
    })

    it('busca por nombre sin tildes/mayúsculas o por código', async () => {
      const a = (await post(unit({ nombre: 'Jamón crudo' }))).json().codigo
      await post(unit({ nombre: 'Queso' }))
      expect((await list('?q=JAMON')).json().items.map((i: any) => i.codigo)).toEqual([a])
      expect((await list(`?q=${a}`)).json().total).toBe(1)
      expect((await list('?q=%25')).json().total).toBe(0) // el % se escapa, no es comodín
    })

    it('pagina con limit y offset', async () => {
      for (const n of ['A', 'B', 'C']) await post(unit({ nombre: n }))
      const r = (await list('?limit=2&offset=2')).json()
      expect(r.total).toBe(3)
      expect(r.items.map((i: any) => i.nombre)).toEqual(['C'])
    })

    it('rechaza parámetros inválidos o desconocidos', async () => {
      expect((await list('?limit=0')).statusCode).toBe(400)
      expect((await list('?limit=999')).statusCode).toBe(400)
      expect((await list('?offset=-1')).statusCode).toBe(400)
      expect((await list('?foo=1')).statusCode).toBe(400)
    })
  })
})
