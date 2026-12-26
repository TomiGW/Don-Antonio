import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import type { Db } from '../../src/db/db.js'
import { printReceipt } from '../../src/modules/sales/service.js'
import { buildAuthedApp } from '../helpers/auth.js'
import type { FakePrinter } from '../helpers/app.js'
import { resetDb } from '../helpers/reset.js'

describe('comprobante de venta', () => {
  let app: FastifyInstance, db: Db, auth: Record<string, string>, printer: FakePrinter
  beforeAll(async () => { ({ app, db, auth, printer } = await buildAuthedApp({ loginRateLimitMax: 1000 })) })
  afterAll(async () => { await app.close() })

  const call = (method: string, url: string, payload?: unknown, headers: Record<string, string> = auth) =>
    app.inject({ method: method as never, url: `/api/v1${url}`, payload: payload as never, headers })

  // El límite de impresión es por IP: cada solicitud usa una IP distinta salvo en el test del límite.
  let ip = 0
  const print = (id: string, headers = auth, remoteAddress = `10.1.${Math.floor(++ip / 250)}.${ip % 250}`) =>
    app.inject({ method: 'POST', url: `/api/v1/sales/${id}/receipt`, headers, remoteAddress })
  const preview = (id: string, headers = auth) => call('GET', `/sales/${id}/receipt`, undefined, headers)

  let queso: string, jamon: string
  beforeEach(async () => {
    await resetDb(db)
    printer.jobs.length = 0
    printer.fail = false
    const mk = async (p: object) => (await call('POST', '/products', p)).json().codigo as string
    queso = await mk({ nombre: 'Queso cremoso', marca: 'X', categoria: 'Lacteos', tipo: 'unitario', precio: 1500, precio_costo: 900, cantidad: 10 })
    jamon = await mk({ nombre: 'Jamón cocido', marca: 'Y', categoria: 'Fiambres', tipo: 'pesable', precio_100g: 800, precio_250g: 760, precio_costo: 500, cantidad: 3 })
  })

  const sell = async (o: object = {}) => {
    const res = await call('POST', '/sales', {
      items: [{ codigo: queso, cantidad: 2 }, { codigo: jamon, cantidad: 350 }], forma_pago: 'efectivo', pago_cliente: 6000, ...o,
    })
    expect(res.statusCode, res.body).toBe(200)
    return res.json().id as string
  }
  const audits = async () => (await db.query<{ actor: string; detail: unknown }>("SELECT actor, detail FROM audit_log WHERE action='receipt.print'")).rows
  const job = (i = 0) => printer.jobs[i]!.toString('latin1')

  it('vista previa: devuelve solo el SVG, sin imprimir ni auditar', async () => {
    const id = await sell()
    const res = await preview(id)
    expect(res.statusCode).toBe(200)
    expect(Object.keys(res.json())).toEqual(['svg'])
    const { svg } = res.json()
    for (const s of ['Don Antonio', 'NO VÁLIDO COMO FACTURA', id, 'Queso cremoso', '2 x $ 1.500,00', 'Jamón cocido', '350 g', '$ 2.660,00', '$ 5.660,00', '$ 6.000,00', '$ 340,00']) {
      expect(svg).toContain(s)
    }
    expect(printer.jobs).toHaveLength(0)
    expect(await audits()).toHaveLength(0)
  })

  it('imprime, responde {id, impreso} y audita con el actor', async () => {
    const id = await sell()
    const res = await print(id)
    expect(res.statusCode, res.body).toBe(200)
    expect(res.json()).toEqual({ id, impreso: true })
    expect(printer.jobs).toHaveLength(1)
    expect(job()).toContain('SIZE 72 mm,')
    expect(job()).toContain('$ 5.660,00')
    expect(await audits()).toEqual([{ actor: 'admin', detail: { venta: id } }])
  })

  it('usa la fecha de la venta (sold_at), no la de impresión', async () => {
    const id = await sell()
    await db.query("UPDATE sales SET sold_at = '2025-03-02T02:30:00Z' WHERE code = $1", [id])
    await print(id)
    expect(job()).toContain('01/03/2025 23:30') // hora de Buenos Aires
  })

  it('reimprimir usa lo guardado aunque el producto se haya editado o eliminado', async () => {
    const id = await sell()
    await print(id)
    await call('PATCH', `/products/${queso}`, { nombre: 'Otro nombre', precio: 9999 })
    await call('DELETE', '/products', { codes: [jamon] })
    expect((await print(id)).statusCode).toBe(200)
    expect(job(1)).toBe(job(0))
    expect(await audits()).toHaveLength(2)
  })

  it('transferencia: sin pago ni vuelto', async () => {
    const id = await sell({ forma_pago: 'transferencia', pago_cliente: undefined })
    await print(id)
    expect(job()).toContain('Transferencia')
    expect(job()).not.toContain('Paga con')
    expect(job()).not.toContain('Vuelto')
  })

  it('ignora cualquier dato que mande el cliente en el cuerpo', async () => {
    const id = await sell()
    const res = await call('POST', `/sales/${id}/receipt`, { total: 1, items: [], svg: 'x', codigo: 'V-999999' })
    expect(res.statusCode).toBe(200)
    expect(job()).toContain('$ 5.660,00')
    expect(job()).toContain(id)
  })

  it('no modifica ventas ni stock', async () => {
    const id = await sell()
    const snap = async () => JSON.stringify([
      (await db.query('SELECT * FROM sales ORDER BY id')).rows,
      (await db.query('SELECT code, stock FROM products ORDER BY id')).rows,
      (await db.query('SELECT count(*) FROM stock_entries')).rows,
    ])
    const before = await snap()
    await preview(id)
    await print(id)
    expect(await snap()).toBe(before)
  })

  it('venta inexistente o borrada → 404 sin imprimir ni auditar', async () => {
    const id = await sell()
    await call('DELETE', `/sales/${id}`)
    for (const code of [id, 'V-999999']) {
      for (const res of [await preview(code), await print(code)]) {
        expect(res.statusCode).toBe(404)
        expect(res.json().error.code).toBe('NOT_FOUND')
      }
    }
    expect(printer.jobs).toHaveLength(0)
    expect(await audits()).toHaveLength(0)
  })

  it('id mal formado (incluye inyección SQL) → 400 sin imprimir', async () => {
    const bad = ['1', 'V-', 'v-000001', 'V-1a', 'V-1234567890123', "V-1' OR '1'='1", 'V-1;DROP TABLE sales', 'V-%00', 'V-１']
    for (const b of bad) {
      for (const res of [await preview(encodeURIComponent(b)), await print(encodeURIComponent(b))]) {
        expect(res.statusCode, b).toBe(400)
      }
    }
    expect(printer.jobs).toHaveLength(0)
  })

  it('exige autenticación (sin token o con token falso)', async () => {
    const id = await sell()
    const headers: Record<string, string>[] = [{}, { authorization: 'Bearer x.y.z' }]
    for (const h of headers) {
      for (const res of [await preview(id, h), await print(id, h)]) {
        expect(res.statusCode).toBe(401)
        expect(res.body).not.toContain('<svg')
      }
    }
    expect(printer.jobs).toHaveLength(0)
  })

  it('falla de impresora → 502 PRINTER_ERROR sin filtrar detalles ni auditar; al reintentar imprime', async () => {
    const id = await sell()
    printer.fail = true
    const res = await print(id)
    expect(res.statusCode).toBe(502)
    expect(res.json().error.code).toBe('PRINTER_ERROR')
    expect(res.body).not.toContain('boom')
    expect(await audits()).toHaveLength(0)
    expect((await call('GET', '/sales')).json().total).toBe(1) // la venta queda intacta
    printer.fail = false
    expect((await print(id)).statusCode).toBe(200)
    expect(await audits()).toHaveLength(1)
  })

  it('si falla la auditoría después de imprimir responde éxito (no invita a imprimir otra copia)', async () => {
    const id = await sell()
    await db.exec('ALTER TABLE audit_log RENAME TO audit_log_off')
    try {
      const res = await print(id)
      expect(res.statusCode, res.body).toBe(200)
      expect(res.json()).toEqual({ id, impreso: true })
      expect(printer.jobs).toHaveLength(1)

      // El fallo no se pierde en silencio: queda en el log.
      const logged: unknown[][] = []
      await printReceipt(db, printer, 'admin', id, { error: (...a) => { logged.push(a) } })
      expect(logged).toHaveLength(1)
      expect(logged[0]![0]).toMatchObject({ venta: id })
    } finally {
      await db.exec('ALTER TABLE audit_log_off RENAME TO audit_log')
    }
    expect(await audits()).toHaveLength(0)
  })

  it('impresiones simultáneas: cada una genera un trabajo completo y su auditoría', async () => {
    const id = await sell()
    const all = await Promise.all(Array.from({ length: 5 }, () => print(id)))
    expect(all.map((r) => r.statusCode)).toEqual([200, 200, 200, 200, 200])
    expect(printer.jobs).toHaveLength(5)
    expect(new Set(printer.jobs.map((j) => j.toString('latin1'))).size).toBe(1)
    expect(await audits()).toHaveLength(5)
  })

  it('limita a 30 impresiones por minuto y por IP; los 401 no consumen cupo y la vista previa sigue disponible', async () => {
    const id = await sell()
    const addr = '10.9.9.9'
    for (let i = 0; i < 40; i++) expect((await print(id, {}, addr)).statusCode).toBeGreaterThanOrEqual(401)
    for (let i = 0; i < 30; i++) expect((await print(id, auth, addr)).statusCode).toBe(200)
    const res = await print(id, auth, addr)
    expect(res.statusCode).toBe(429)
    expect(res.json().error.code).toBe('RATE_LIMITED')
    expect(printer.jobs).toHaveLength(30)
    expect((await app.inject({ method: 'GET', url: `/api/v1/sales/${id}/receipt`, headers: auth, remoteAddress: addr })).statusCode).toBe(200)
  })
})
