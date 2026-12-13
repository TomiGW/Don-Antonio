import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import type { Db } from '../../src/db/db.js'
import { buildAuthedApp } from '../helpers/auth.js'
import { resetDb } from '../helpers/reset.js'
import { buildXlsx, sheet, unitRow, zipWith } from '../helpers/xlsx.js'
import { multipartBody, uploadDryRun } from '../helpers/upload.js'

describe('seguridad de la carga de archivos', () => {
  let app: FastifyInstance, db: Db, auth: Record<string, string>
  beforeAll(async () => { ({ app, db, auth } = await buildAuthedApp({ loginRateLimitMax: 1000, importMaxFileBytes: 200_000 })) })
  afterAll(async () => { await app.close() })
  beforeEach(async () => { await resetDb(db) })

  const up = (name: string, buf: Buffer) => uploadDryRun(app, auth, name, buf)
  const valid = () => buildXlsx(sheet(unitRow('A1')))

  it('zip bomb (tamaño descomprimido declarado enorme) ⇒ 422 sin descomprimir', async () => {
    const bomb = await zipWith({ 'xl/worksheets/relleno.xml': Buffer.alloc(45 * 1024 * 1024, 0) }, await valid())
    expect(bomb.length).toBeLessThan(200_000) // pesa poco comprimido
    const res = await up('bomba.xlsx', bomb)
    expect(res.statusCode).toBe(422)
    expect(res.json().error.code).toBe('TOO_LARGE_UNCOMPRESSED')
  })

  it('archivo que supera el tamaño máximo ⇒ 413', async () => {
    const res = await up('grande.xlsx', Buffer.concat([await valid(), Buffer.alloc(300_000, 1)]))
    expect(res.statusCode).toBe(413)
  })

  it('xlsx con macros (vbaProject.bin) ⇒ 415', async () => {
    const res = await up('macro.xlsx', await zipWith({ 'xl/vbaProject.bin': 'MZ...' }, await valid()))
    expect(res.statusCode).toBe(415)
  })

  it('zip que no es un libro de Excel ⇒ 415', async () => {
    const res = await up('zip.xlsx', await zipWith({ 'hola.txt': 'hola' }))
    expect(res.statusCode).toBe(415)
  })

  it('zip con rutas de escape (zip slip) ⇒ 415', async () => {
    const res = await up('slip.xlsx', await zipWith({ '../../evil.txt': 'x' }, await valid()))
    expect(res.statusCode).toBe(415)
  })

  it('ejecutables / html disfrazados de .xlsx ⇒ 415', async () => {
    for (const content of [Buffer.from('MZ\x90\x00\x03'), Buffer.from('<script>alert(1)</script>'), Buffer.from('PK\x03\x04truncado')]) {
      expect((await up('disfraz.xlsx', content)).statusCode).toBe(415)
    }
  })

  it('xlsx con XML interno corrupto ⇒ 422 controlado (no 500, no cuelga)', async () => {
    const res = await up('roto.xlsx', await zipWith({ 'xl/worksheets/sheet1.xml': '<<<no es xml' }, await valid()))
    expect(res.statusCode).toBe(422)
    expect(res.json().error.code).toBe('PARSE_FAILED')
  })

  it('XXE: una entidad externa en el XML no se resuelve ni filtra archivos', async () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c t="inlineStr"><is><t>&e;</t></is></c></row></sheetData></worksheet>`
    const res = await up('xxe.xlsx', await zipWith({ 'xl/worksheets/sheet1.xml': xxe }, await valid()))
    expect(res.body).not.toContain('root:')
    expect(res.statusCode).toBeLessThan(500)
  })

  it('fórmulas y payloads tipo CSV-injection en textos ⇒ error de fila, no se almacenan', async () => {
    for (const evil of ['=HYPERLINK("http://evil","x")', '+cmd|"/c calc"!A0', '@SUM(1+1)', '-2+3']) {
      const res = await up('f.xlsx', await buildXlsx(sheet(unitRow('A1', { nombre: evil }))))
      expect(res.statusCode).toBe(200)
      expect(res.json().canContinue, evil).toBe(false)
      expect(res.json().errors[0]).toMatchObject({ field: 'nombre', code: 'INVALID' })
    }
  })

  it('una celda con fórmula sin valor calculado no se evalúa (queda como dato faltante)', async () => {
    const res = await up('f.xlsx', await buildXlsx(sheet(unitRow('A1', { precio: { formula: '1+1' } }))))
    expect(res.json().errors[0]).toMatchObject({ field: 'precio', code: 'MISSING' })
  })

  it('columnas con nombres peligrosos (__proto__, constructor) se ignoran sin contaminar', async () => {
    const buf = await buildXlsx([[...sheet()[0]!, '__proto__', 'constructor'], [...unitRow('A1'), 'x', 'y']])
    const res = await up('p.xlsx', buf)
    expect(res.statusCode).toBe(200)
    expect(res.json().canContinue).toBe(true)
    expect(({} as any).x).toBeUndefined()
  })

  it('campos de formulario adicionales o varios archivos ⇒ 4xx, nunca 500', async () => {
    const { payload, contentType } = await multipartBody('a.xlsx', await valid())
    const extra = Buffer.concat([Buffer.from(payload.toString('latin1').replace(/--\r\n$/, '')),
      Buffer.from('\r\nContent-Disposition: form-data; name="x"\r\n\r\ny\r\n'), Buffer.from(contentType.split('boundary=')[1]!.replace(/^/, '--')), Buffer.from('--\r\n')])
    const res = await app.inject({ method: 'POST', url: '/api/v1/imports/products/dry-run', headers: { ...auth, 'content-type': contentType }, payload: extra })
    expect(res.statusCode).toBeLessThan(500)
  })

  it('nada del archivo llega al disco ni a la DB si hay errores', async () => {
    await up('malo.xlsx', await buildXlsx(sheet(unitRow('A1', { precio: -1 }))))
    expect((await db.query('SELECT count(*)::int c FROM products')).rows[0].c).toBe(0)
    expect((await db.query('SELECT count(*)::int c FROM import_batches')).rows[0].c).toBe(0)
  })
})
