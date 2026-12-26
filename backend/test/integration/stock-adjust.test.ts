import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import type { Db } from '../../src/db/db.js'
import { buildAuthedApp } from '../helpers/auth.js'
import { resetDb } from '../helpers/reset.js'

const unit = (o: Record<string, unknown> = {}) => ({
  nombre: 'Queso cremoso', marca: 'La Serenísima', categoria: 'Lacteos', tipo: 'unitario', precio: 1500, precio_costo: 900, cantidad: 10, ...o,
})

describe('ajuste manual de stock: permisos, límites e interacción con ventas', () => {
  let app: FastifyInstance, db: Db, auth: Record<string, string>
  beforeAll(async () => { ({ app, db, auth } = await buildAuthedApp({ loginRateLimitMax: 1000 })) })
  afterAll(async () => { await app.close() })
  beforeEach(async () => { await resetDb(db) })

  const call = (method: string, url: string, payload?: unknown, headers = auth) =>
    app.inject({ method: method as any, url: `/api/v1${url}`, payload: payload as any, headers })
  const load = async () => (await call('POST', '/products', unit())).json().codigo as string
  const adjust = (code: string, stock: unknown, headers = auth) => call('PATCH', `/products/${code}/stock`, { stock }, headers)
  const sell = async (code: string, cantidad: number) =>
    call('POST', '/sales', { items: [{ codigo: code, cantidad }], forma_pago: 'transferencia' })
  const stockOf = async (code: string) => Number((await db.query('SELECT stock FROM products WHERE code=$1', [code])).rows[0].stock)
  const ledgerSum = async (code: string) => Number((await db.query(
    'SELECT COALESCE(SUM(e.delta),0) s FROM stock_entries e JOIN products p ON p.id=e.product_id WHERE p.code=$1', [code])).rows[0].s)

  it('sin token o con token inválido ⇒ 401 y no cambia nada', async () => {
    const code = await load()
    expect((await adjust(code, 1, {})).statusCode).toBe(401)
    expect((await adjust(code, 1, { authorization: 'Bearer falso' })).statusCode).toBe(401)
    expect(await stockOf(code)).toBe(10)
  })

  it('acepta 0 y el máximo (1.000.000); rechaza el máximo + 1 señalando el campo stock', async () => {
    const code = await load()
    expect((await adjust(code, 0)).statusCode).toBe(200)
    expect((await adjust(code, 1_000_000)).statusCode).toBe(200)
    const res = await adjust(code, 1_000_001)
    expect(res.statusCode).toBe(400)
    expect(res.json().error.details[0].field).toBe('stock')
    expect(await stockOf(code)).toBe(1_000_000)
    expect(await ledgerSum(code)).toBe(1_000_000)
  })

  it('producto eliminado ⇒ 404', async () => {
    const code = await load()
    await call('DELETE', '/products', { codes: [code] })
    expect((await adjust(code, 3)).statusCode).toBe(404)
    expect(await stockOf(code)).toBe(10)
  })

  it('unitario: queda auditado con valor anterior y nuevo', async () => {
    const code = await load()
    await adjust(code, 4)
    const log = (await db.query(`SELECT actor, detail FROM audit_log WHERE action='product.stock_adjust'`)).rows
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({ actor: 'admin', detail: { codigo: code, anterior: 10, nuevo: 4 } })
  })

  it('después del ajuste las ventas respetan el nuevo stock', async () => {
    const code = await load()
    await adjust(code, 2)
    expect((await sell(code, 3)).statusCode).toBe(422)
    expect((await sell(code, 2)).statusCode).toBe(200)
    expect(await stockOf(code)).toBe(0)
    expect(await ledgerSum(code)).toBe(0)
  })

  it('RIESGO valor absoluto: un ajuste calculado antes de una venta la pisa', async () => {
    const code = await load() // la pantalla muestra 10
    await sell(code, 3) // venta mientras el modal está abierto: quedan 7
    await adjust(code, 12) // el usuario quiso "sumar 2" a lo que veía
    expect(await stockOf(code)).toBe(12) // debería ser 9
    expect(await ledgerSum(code)).toBe(12) // el libro cierra igual: el error no es detectable por descuadre
  })

  it('RIESGO ajuste + borrado de venta: la corrección se cuenta dos veces', async () => {
    const code = await load()
    const venta = (await sell(code, 3)).json().id as string // venta mal cargada: en la góndola siguen 10
    await adjust(code, 10) // se corrige a mano
    expect((await call('DELETE', `/sales/${venta}`)).statusCode).toBe(200)
    expect(await stockOf(code)).toBe(13)
    expect(await ledgerSum(code)).toBe(13)
  })
})
