import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import ExcelJS from 'exceljs'
import type { Db } from '../../src/db/db.js'
import { buildAuthedApp } from '../helpers/auth.js'
import { resetDb } from '../helpers/reset.js'
import { buildXlsx, manyRows, pesoRow, sheet, unitRow, type Cell } from '../helpers/xlsx.js'
import { uploadDryRun } from '../helpers/upload.js'

describe('importación masiva', () => {
  let app: FastifyInstance, db: Db, auth: Record<string, string>
  beforeAll(async () => { ({ app, db, auth } = await buildAuthedApp({ loginRateLimitMax: 1000, importMaxRows: 1000 })) })
  afterAll(async () => { await app.close() })
  beforeEach(async () => { await resetDb(db) })

  const dry = async (rows: Cell[][], name = 'carga.xlsx') => uploadDryRun(app, auth, name, await buildXlsx(rows))
  const commit = (id: string, headers = auth) => app.inject({ method: 'POST', url: `/api/v1/imports/products/${id}/commit`, headers })
  const cancel = (id: string) => app.inject({ method: 'DELETE', url: `/api/v1/imports/products/${id}`, headers: auth })
  const count = async (t: string) => (await db.query(`SELECT count(*)::int c FROM ${t}`)).rows[0].c as number
  const product = async (code: string) => (await db.query('SELECT * FROM products WHERE code=$1', [code])).rows[0]
  const seed = (code: string, stock = 10, extra: Record<string, unknown> = {}) =>
    db.query(`INSERT INTO products (code,name,brand,name_key,brand_key,kind,price_unit,cost_price,stock,is_offer,deleted_at)
              VALUES ($1,$2,'marca','producto ' || lower($1),'marca','unitario',100,50,$3,false,$4)`,
      [code, extra.name ?? `Producto ${code}`, stock, extra.deleted ? new Date() : null])

  describe('POST /imports/products/dry-run', () => {
    it('exige autenticación', async () => {
      expect((await uploadDryRun(app, {}, 'a.xlsx', await buildXlsx(sheet(unitRow('A1'))))).statusCode).toBe(401)
    })

    it('archivo válido: 200, canContinue y lote pendiente; no escribe productos', async () => {
      const res = await dry(sheet(unitRow('A1'), unitRow('A2'), pesoRow('B1')))
      expect(res.statusCode).toBe(200)
      const b = res.json()
      expect(b.canContinue).toBe(true)
      expect(b.batchId).toMatch(/^[0-9a-f-]{36}$/)
      expect(b.summary).toEqual({ totalRows: 3, newProducts: 3, existingProducts: 0, codesToGenerate: 0, errorRows: 0, unitsToAdd: 12 })
      expect(b.errors).toEqual([])
      expect(b.warnings).toEqual([])
      expect(await count('products')).toBe(0)
      const batch = (await db.query('SELECT status, file_sha256 FROM import_batches')).rows
      expect(batch).toEqual([{ status: 'pending', file_sha256: expect.stringMatching(/^[0-9a-f]{64}$/) }])
    })

    it('código ya existente ⇒ warning (se puede continuar)', async () => {
      await seed('A1')
      const b = (await dry(sheet(unitRow('A1', { cantidad: 7 }), unitRow('A2')))).json()
      expect(b.canContinue).toBe(true)
      expect(b.summary).toMatchObject({ newProducts: 1, existingProducts: 1 })
      expect(b.warnings).toEqual([{ row: 2, codigo: 'A1', code: 'EXISTING_CODE',
        message: "El código 'A1' corresponde al producto 'Producto A1' del sistema: se modificará dicho producto (se actualizarán sus datos y se sumarán 7 unidades al stock)." }])
    })

    it('código de un producto eliminado ⇒ warning de reactivación', async () => {
      await seed('A1', 0, { deleted: true })
      const b = (await dry(sheet(unitRow('A1')))).json()
      expect(b.warnings[0]).toMatchObject({ code: 'REACTIVATED_CODE', codigo: 'A1' })
      expect(b.canContinue).toBe(true)
    })

    it('valores mal cargados ⇒ errores con fila, producto, campo y mensaje; no continúa ni guarda lote', async () => {
      const b = (await dry(sheet(unitRow('A1'), unitRow('A2', { precio: -3 }), unitRow('A3', { nombre: null, cantidad: 1.5 })))).json()
      expect(b.canContinue).toBe(false)
      expect(b.batchId).toBeNull()
      expect(b.summary.errorRows).toBe(2)
      expect(b.errors).toEqual([
        { row: 3, codigo: 'A2', field: 'precio', code: 'INVALID', message: "El valor cargado en 'precio' es incorrecto." },
        { row: 4, codigo: 'A3', field: 'nombre', code: 'MISSING', message: "Falta cargar el siguiente dato: 'nombre'." },
        { row: 4, codigo: 'A3', field: 'cantidad', code: 'INVALID', message: "El valor cargado en 'cantidad' es incorrecto." },
      ])
      expect(await count('import_batches')).toBe(0)
    })

    it('código vacío en una fila nueva: válido, se generará el código al confirmar', async () => {
      const b = (await dry(sheet(unitRow('', { codigo: null, nombre: 'Sin codigo' })))).json()
      expect(b.errors).toEqual([])
      expect(b.canContinue).toBe(true)
      expect(b.summary).toMatchObject({ newProducts: 1, existingProducts: 0, codesToGenerate: 1 })
      expect(b.warnings).toEqual([])
    })

    it('código vacío pero nombre+marca de un producto existente ⇒ warning con el código del sistema', async () => {
      await seed('X7', 3, { name: 'Queso' })
      await db.query(`UPDATE products SET name_key='queso', brand_key='m', brand='M' WHERE code='X7'`)
      const b = (await dry(sheet(unitRow('', { codigo: null, nombre: 'QUESO', marca: 'm', cantidad: 4 })))).json()
      expect(b.canContinue).toBe(true)
      expect(b.summary).toMatchObject({ newProducts: 0, existingProducts: 1, codesToGenerate: 0 })
      expect(b.warnings).toEqual([{ row: 2, codigo: 'X7', code: 'MATCHED_BY_NAME',
        message: "El producto 'QUESO' (m) ya existe en el sistema con el código 'X7': se modificará dicho producto (se actualizarán sus datos y se sumarán 4 unidades al stock)." }])
    })

    it('una oferta sin código nunca se asocia por nombre: es un producto nuevo', async () => {
      await seed('X7', 3, { name: 'Queso' })
      await db.query(`UPDATE products SET name_key='queso', brand_key='m' WHERE code='X7'`)
      const b = (await dry(sheet(unitRow('', { codigo: null, nombre: 'Queso', marca: 'M', es_oferta: 'si' })))).json()
      expect(b.summary).toMatchObject({ newProducts: 1, existingProducts: 0 })
      expect(b.warnings).toEqual([])
    })

    it('un producto eliminado no se asocia por nombre (se crea uno nuevo)', async () => {
      await seed('X7', 0, { name: 'Queso', deleted: true })
      await db.query(`UPDATE products SET name_key='queso', brand_key='m' WHERE code='X7'`)
      const b = (await dry(sheet(unitRow('', { codigo: null, nombre: 'Queso', marca: 'M' })))).json()
      expect(b.summary).toMatchObject({ newProducts: 1, existingProducts: 0 })
    })

    it('fila sin código resuelta por nombre + otra fila con ese mismo código ⇒ código repetido', async () => {
      await seed('X7', 3, { name: 'Queso' })
      await db.query(`UPDATE products SET name_key='queso', brand_key='m' WHERE code='X7'`)
      const b = (await dry(sheet(
        unitRow('', { codigo: null, nombre: 'Queso', marca: 'M' }), unitRow('X7', { nombre: 'Queso', marca: 'M' })))).json()
      expect(b.canContinue).toBe(false)
      expect(b.errors.map((e: any) => e.code)).toEqual(['DUPLICATE_CODE_IN_FILE', 'DUPLICATE_CODE_IN_FILE'])
    })

    it('códigos repetidos dentro del archivo ⇒ error en cada fila involucrada', async () => {
      const b = (await dry(sheet(unitRow('A1'), unitRow('A2'), unitRow('a1', { nombre: 'Otro' })))).json()
      expect(b.canContinue).toBe(false)
      const dups = b.errors.filter((e: any) => e.code === 'DUPLICATE_CODE_IN_FILE')
      expect(dups.map((e: any) => e.row)).toEqual([2, 4])
      expect(dups[0].message).toBe("El código 'A1' está repetido en el archivo (filas 2, 4).")
    })

    it('mismo nombre+marca en dos filas nuevas ⇒ error, salvo que sean ofertas', async () => {
      const same = { nombre: 'Queso', marca: 'M' }
      const bad = (await dry(sheet(unitRow('A1', same), unitRow('A2', { nombre: 'QUESO', marca: 'm' })))).json()
      expect(bad.errors.map((e: any) => e.code)).toEqual(['DUPLICATE_PRODUCT_IN_FILE', 'DUPLICATE_PRODUCT_IN_FILE'])
      const ok = (await dry(sheet(unitRow('A1', same), unitRow('A2', { ...same, es_oferta: 'si' })))).json()
      expect(ok.canContinue).toBe(true)
    })

    it('fila nueva cuyo nombre+marca ya pertenece a OTRO producto del sistema ⇒ error', async () => {
      await seed('X1', 5, { name: 'Queso' })
      await db.query(`UPDATE products SET name_key='queso', brand_key='m' WHERE code='X1'`)
      const b = (await dry(sheet(unitRow('A1', { nombre: 'Queso', marca: 'M' })))).json()
      expect(b.canContinue).toBe(false)
      expect(b.errors[0]).toMatchObject({ row: 2, code: 'DUPLICATE_PRODUCT' })
    })

    it('errores y warnings conviven en la misma respuesta', async () => {
      await seed('A1')
      const b = (await dry(sheet(unitRow('A1'), unitRow('A2', { categoria: 'Ferretería' })))).json()
      expect(b.canContinue).toBe(false)
      expect(b.warnings).toHaveLength(1)
      expect(b.errors).toHaveLength(1)
    })

    it('limita la cantidad de errores listados pero informa el total', async () => {
      const b = (await dry(sheet(...Array.from({ length: 250 }, (_, i) => unitRow(`E${i}`, { precio: -1 }))))).json()
      expect(b.totalErrors).toBe(250)
      expect(b.errors).toHaveLength(200)
      expect(b.errorsTruncated).toBe(true)
    })

    it('estructura inválida ⇒ 422 con código y mensaje', async () => {
      const res = await dry([['codigo', 'nombre'], ['A', 'B']])
      expect(res.statusCode).toBe(422)
      expect(res.json().error.code).toBe('MISSING_COLUMN')
      expect((await dry([['codigo']])).json().error.code).toBe('MISSING_COLUMN')
    })

    it('formato no compatible ⇒ 415 con el mensaje para el usuario', async () => {
      for (const name of ['datos.csv', 'viejo.xls', 'macros.xlsm', 'texto.txt', 'sin-extension']) {
        const res = await uploadDryRun(app, auth, name, await buildXlsx(sheet(unitRow('A1'))))
        expect(res.statusCode, name).toBe(415)
        expect(res.json().error).toEqual({ code: 'UNSUPPORTED_FILE', message: 'El formato del archivo no es compatible. Solo se admiten archivos Excel (.xlsx).' })
      }
      const fake = await uploadDryRun(app, auth, 'falso.xlsx', Buffer.from('<html>no soy excel</html>'))
      expect(fake.statusCode).toBe(415)
    })

    it('sin archivo ⇒ 400', async () => {
      const res = await app.inject({ method: 'POST', url: '/api/v1/imports/products/dry-run', headers: auth, payload: {} })
      expect(res.statusCode).toBe(400)
    })
  })

  describe('POST /imports/products/:batchId/commit', () => {
    const ready = async (rows: Cell[][]) => (await dry(rows)).json().batchId as string

    it('exige autenticación y valida el id', async () => {
      expect((await commit('00000000-0000-0000-0000-000000000000', {})).statusCode).toBe(401)
      expect((await commit('no-es-uuid')).statusCode).toBe(400)
      expect((await commit('00000000-0000-0000-0000-000000000000')).statusCode).toBe(404)
    })

    it('crea los nuevos con el código del archivo, suma stock a los existentes y registra el libro', async () => {
      await seed('A1', 10)
      const id = await ready(sheet(
        unitRow('A1', { cantidad: 5, precio: 1200, nombre: 'Producto A1' }),
        unitRow('A2', { cantidad: 3, es_oferta: 'si' }),
        pesoRow('B1', { cantidad: 0 }),
        pesoRow('B2', { cantidad: 4, distribuidor: 'Norte' }),
      ))
      const res = await commit(id)
      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({ batchId: id, created: 3, updated: 1, stockAdded: 12 })

      expect(await product('A1')).toMatchObject({ stock: 15, deleted_at: null })
      expect(Number((await product('A1')).price_unit)).toBe(1200)
      expect(await product('A2')).toMatchObject({ stock: 3, is_offer: true, kind: 'unitario' })
      expect(await product('B1')).toMatchObject({ stock: 0, last_entry_at: null, kind: 'pesable' })
      expect(Number((await product('B2')).price_250g)).toBe(1900)

      const e = (await db.query(`SELECT p.code, e.delta, e.source, e.import_batch_id FROM stock_entries e JOIN products p ON p.id=e.product_id ORDER BY p.code`)).rows
      expect(e.map((x) => [x.code, x.delta, x.source])).toEqual([['A1', 5, 'import'], ['A2', 3, 'import'], ['B2', 4, 'import']])
      expect(e.every((x) => x.import_batch_id === id)).toBe(true)
      expect((await db.query('SELECT name FROM distributors ORDER BY name')).rows.map((r) => r.name)).toEqual(['Norte', 'Sur'])
      expect((await db.query(`SELECT status FROM import_batches WHERE id=$1`, [id])).rows[0].status).toBe('committed')
      const a = (await db.query(`SELECT detail FROM audit_log WHERE action='import.commit'`)).rows
      expect(a).toHaveLength(1)
      expect(a[0].detail).toMatchObject({ batchId: id, created: 3, updated: 1, stockAdded: 12 })
    })

    it('es idempotente: un segundo commit no duplica el stock', async () => {
      const id = await ready(sheet(unitRow('A1', { cantidad: 5 })))
      expect((await commit(id)).statusCode).toBe(200)
      const again = await commit(id)
      expect(again.statusCode).toBe(409)
      expect(again.json().error.code).toBe('ALREADY_COMMITTED')
      expect((await product('A1')).stock).toBe(5)
    })

    it('dos commits simultáneos: solo uno aplica', async () => {
      const id = await ready(sheet(unitRow('A1', { cantidad: 5 })))
      const [a, b] = await Promise.all([commit(id), commit(id)])
      expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409])
      expect((await product('A1')).stock).toBe(5)
    })

    it('lote vencido ⇒ 410; cancelado ⇒ 409', async () => {
      const id = await ready(sheet(unitRow('A1')))
      await db.query(`UPDATE import_batches SET expires_at = now() - interval '1 minute' WHERE id=$1`, [id])
      const res = await commit(id)
      expect(res.statusCode).toBe(410)
      expect(res.json().error.code).toBe('BATCH_EXPIRED')

      const id2 = await ready(sheet(unitRow('A2')))
      expect((await cancel(id2)).statusCode).toBe(204)
      expect((await commit(id2)).json().error.code).toBe('BATCH_CANCELLED')
      expect((await cancel(id2)).statusCode).toBe(409)
      expect((await cancel('00000000-0000-0000-0000-000000000000')).statusCode).toBe(404)
      expect(await count('products')).toBe(0)
    })

    it('reclasifica al confirmar: si el código apareció mientras tanto, se trata como existente', async () => {
      const id = await ready(sheet(unitRow('A1', { cantidad: 5 })))
      await seed('A1', 4) // otra carga creó el producto entre el dry-run y el commit
      const res = await commit(id)
      expect(res.statusCode).toBe(200)
      expect(res.json()).toMatchObject({ created: 0, updated: 1, stockAdded: 5 })
      expect((await product('A1')).stock).toBe(9)
    })

    it('si los datos cambiaron de forma conflictiva ⇒ 409, no aplica nada y el lote sigue pendiente', async () => {
      const id = await ready(sheet(unitRow('A1', { nombre: 'Queso', marca: 'M' }), unitRow('A2')))
      await seed('X9', 1)
      await db.query(`UPDATE products SET name_key='queso', brand_key='m' WHERE code='X9'`) // otro producto toma el nombre
      const res = await commit(id)
      expect(res.statusCode).toBe(409)
      expect(res.json().error.code).toBe('DATA_CHANGED')
      expect(await count('stock_entries')).toBe(0)
      expect(await product('A2')).toBeUndefined()
      expect((await db.query('SELECT status FROM import_batches WHERE id=$1', [id])).rows[0].status).toBe('pending')
    })

    it('commit: fila sin código crea el producto con código autogenerado; con nombre existente suma al existente', async () => {
      await seed('X7', 3, { name: 'Queso' })
      await db.query(`UPDATE products SET name_key='queso', brand_key='m', brand='M' WHERE code='X7'`)
      const id = await ready(sheet(
        unitRow('', { codigo: null, nombre: 'Nuevo uno', marca: 'Z', cantidad: 2 }),
        unitRow('', { codigo: null, nombre: 'Queso', marca: 'M', cantidad: 4 }),
        pesoRow('', { codigo: null, nombre: 'Nuevo dos', marca: 'Z', cantidad: 1 }),
      ))
      const res = await commit(id)
      expect(res.statusCode).toBe(200)
      expect(res.json()).toMatchObject({ created: 2, updated: 1, stockAdded: 7 })
      expect((await product('X7')).stock).toBe(7)
      const gen = (await db.query(`SELECT code, name, stock FROM products WHERE code LIKE 'P-%' ORDER BY code`)).rows
      expect(gen.map((g) => [g.code, g.name, g.stock])).toEqual([['P-000001', 'Nuevo uno', 2], ['P-000002', 'Nuevo dos', 1]])
      expect(await count('stock_entries')).toBe(3)
    })

    it('commit: los códigos generados no pisan códigos explícitos del archivo ni existentes', async () => {
      await seed('P-000002', 1)
      const id = await ready(sheet(
        unitRow('P-000001', { nombre: 'Explícito' }),
        unitRow('', { codigo: null, nombre: 'Generado', marca: 'G' }),
      ))
      expect((await commit(id)).statusCode).toBe(200)
      expect((await product('P-000001')).name).toBe('Explícito')
      const g = (await db.query(`SELECT code FROM products WHERE name='Generado'`)).rows[0]
      expect(g.code).toBe('P-000003')
    })

    it('reactiva productos eliminados', async () => {
      await seed('A1', 0, { deleted: true })
      const id = await ready(sheet(unitRow('A1', { cantidad: 2 })))
      await commit(id)
      expect(await product('A1')).toMatchObject({ deleted_at: null, stock: 2 })
    })

    it('mantiene stock == suma del libro y soporta un volumen grande', async () => {
      const id = await ready([...sheet(), ...manyRows(1000)])
      const res = await commit(id)
      expect(res.statusCode).toBe(200)
      expect(res.json()).toMatchObject({ created: 1000 })
      const bad = (await db.query(`SELECT count(*)::int c FROM products p
         WHERE p.stock <> COALESCE((SELECT SUM(delta) FROM stock_entries e WHERE e.product_id=p.id),0)`)).rows[0].c
      expect(bad).toBe(0)
    })
  })

  describe('límite de filas', () => {
    it('supera IMPORT_MAX_ROWS ⇒ 422 TOO_MANY_ROWS', async () => {
      const small = await buildAuthedApp({ loginRateLimitMax: 1000, importMaxRows: 3 })
      const res = await uploadDryRun(small.app, small.auth, 'a.xlsx', await buildXlsx(sheet(...manyRows(4))))
      expect(res.statusCode).toBe(422)
      expect(res.json().error.code).toBe('TOO_MANY_ROWS')
      await small.app.close()
    })
  })

  describe('GET /imports/products/template', () => {
    it('entrega un .xlsx con los encabezados esperados', async () => {
      expect((await app.inject({ method: 'GET', url: '/api/v1/imports/products/template' })).statusCode).toBe(401)
      const res = await app.inject({ method: 'GET', url: '/api/v1/imports/products/template', headers: auth })
      expect(res.statusCode).toBe(200)
      expect(res.headers['content-type']).toContain('spreadsheetml')
      const wb = new ExcelJS.Workbook()
      await wb.xlsx.load(res.rawPayload as any)
      const header = (wb.getWorksheet('Productos')!.getRow(1).values as string[]).slice(1)
      expect(header).toEqual(['codigo', 'nombre', 'marca', 'categoria', 'tipo', 'descripcion', 'precio', 'precio_100g', 'precio_250g', 'costo', 'cantidad', 'distribuidor', 'es_oferta'])
    })

    /** Lee las opciones del desplegable de `categoria` de la planilla descargada (rango de la hoja oculta). */
    const dropdownOptions = async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/imports/products/template', headers: auth })
      const wb = new ExcelJS.Workbook()
      await wb.xlsx.load(res.rawPayload as any)
      const ws = wb.getWorksheet('Productos')!
      const validation = ws.getCell('D2').dataValidation
      expect(validation.type).toBe('list')
      const [, sheetName, last] = /^(\w+)!\$A\$1:\$A\$(\d+)$/.exec(String(validation.formulae![0]))!
      const list = wb.getWorksheet(sheetName!)!
      expect(list.state).toBe('hidden')
      return Array.from({ length: Number(last) }, (_, i) => list.getCell(i + 1, 1).value)
    }

    it('tipo es un desplegable Pesable / Unitario', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/imports/products/template', headers: auth })
      const wb = new ExcelJS.Workbook()
      await wb.xlsx.load(res.rawPayload as any)
      const validation = wb.getWorksheet('Productos')!.getCell('E2').dataValidation
      expect(validation).toMatchObject({ type: 'list', formulae: ['"Pesable,Unitario"'] })
    })

    it('categoria es un desplegable con las categorías disponibles', async () => {
      expect(await dropdownOptions()).toEqual(['Fiambres', 'Lacteos', 'Pastas', 'Conservar', 'Bebidas', 'Veganos'])
    })

    it('una categoría nueva aparece en el desplegable y se puede usar en la carga masiva', async () => {
      const created = await app.inject({ method: 'POST', url: '/api/v1/categories', headers: auth, payload: { nombre: 'Limpieza' } })
      expect(created.statusCode).toBe(201)
      expect(await dropdownOptions()).toEqual(['Fiambres', 'Lacteos', 'Pastas', 'Conservar', 'Bebidas', 'Veganos', 'Limpieza'])
      const id = (await dry(sheet(unitRow('L1', { categoria: 'limpieza' })))).json().batchId
      expect((await commit(id)).statusCode).toBe(200)
      expect(await product('L1')).toMatchObject({ kind: 'unitario', category_id: created.json().id })
    })
  })

  describe('categoría y descripción en la carga masiva', () => {
    const ready = async (rows: Cell[][]) => (await dry(rows)).json().batchId as string

    it('categoría y tipo obligatorios; los precios que no corresponden al tipo + categoría se ignoran', async () => {
      const b = (await dry(sheet(
        unitRow('A1', { categoria: null }),
        unitRow('A2', { categoria: 'Ferretería' }),
        unitRow('A3', { categoria: 'lácteos', precio_100g: 10, precio_250g: 20 }),   // unitario: se ignoran los precios por tramos
        pesoRow('B1', { categoria: 'FIAMBRES', precio: 999 }),                     // fiambre pesable: se ignora "precio"
        pesoRow('B2', { precio: 500, precio_100g: null, precio_250g: null }),      // fiambre pesable sin tramos ⇒ error
        unitRow('C1', { tipo: 'Pesable', precio: 4000, precio_100g: 1 }),          // pesable por kilo (Lacteos): precio = por kilo
        unitRow('D1', { tipo: null }),
        unitRow('E1', { tipo: 'granel' }),
        unitRow('F1', { categoria: 'Fiambres', precio: 700 }),                     // fiambre unitario: usa "precio"
      ))).json()
      expect(b.errors.map((e: any) => [e.row, e.field, e.code])).toEqual([
        [2, 'categoria', 'MISSING'], [3, 'categoria', 'INVALID'], [6, 'precio_100g', 'MISSING'], [6, 'precio_250g', 'MISSING'],
        [8, 'tipo', 'MISSING'], [9, 'tipo', 'INVALID'],
      ])
    })

    it('pesable por kilo y fiambre unitario se guardan con su precio y su tipo', async () => {
      const id = await ready(sheet(
        unitRow('K1', { tipo: 'pesable', categoria: 'Lacteos', precio: 4000 }),
        unitRow('K2', { tipo: 'Unitario', categoria: 'Fiambres', precio: 700 }),
        pesoRow('K3'),
      ))
      expect((await commit(id)).statusCode).toBe(200)
      expect(await product('K1')).toMatchObject({ kind: 'pesable', category_id: 2, price_100g: null })
      expect(Number((await product('K1')).price_unit)).toBe(4000)
      expect(await product('K2')).toMatchObject({ kind: 'unitario', category_id: 1, price_100g: null })
      expect(await product('K3')).toMatchObject({ kind: 'pesable', category_id: 1, price_unit: null })
    })

    it('al confirmar guarda categoría y descripción (y las actualiza en productos existentes)', async () => {
      await seed('A1')
      const id = await ready(sheet(
        unitRow('A1', { categoria: 'Bebidas', descripcion: 'Gaseosa 2 L' }),
        pesoRow('B1', { descripcion: 'Jamón cocido natural' }),
        unitRow('A2', { categoria: 'Veganos' }),
      ))
      expect((await commit(id)).statusCode).toBe(200)
      expect(await product('A1')).toMatchObject({ category_id: 5, description: 'Gaseosa 2 L', kind: 'unitario' })
      expect(await product('B1')).toMatchObject({ category_id: 1, description: 'Jamón cocido natural', kind: 'pesable' })
      expect(await product('A2')).toMatchObject({ category_id: 6, description: null })
    })

    it('una planilla sin la columna "costo" ya NO se rechaza', async () => {
      const res = await dry([['nombre', 'marca', 'categoria', 'tipo', 'precio', 'precio_100g', 'precio_250g', 'cantidad'], ['X', 'M', 'Lacteos', 'Unitario', 1, null, null, 1]])
      expect(res.statusCode).toBe(200)
      expect(res.json()).toMatchObject({ canContinue: true, errors: [] })
    })

    it('una planilla vieja (con "tipo" y sin "categoria") se rechaza pidiendo la columna categoria', async () => {
      const res = await dry([['nombre', 'marca', 'tipo', 'precio', 'precio_100g', 'precio_250g', 'costo', 'cantidad'], ['X', 'M', 'Unitario', 1, null, null, 1, 1]])
      expect(res.statusCode).toBe(422)
      expect(res.json().error).toMatchObject({ code: 'MISSING_COLUMN' })
      expect(res.json().error.message).toContain('categoria')
    })
  })
})
