import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { buildTemplate } from '../../src/excel/template.js'
import { parseProductsFile, ExcelError } from '../../src/excel/parse.js'
import { SEED_CATEGORIES } from '../helpers/categories.js'
import { buildXlsx, HEADERS, pesoRow, sheet, unitRow, type Cell } from '../helpers/xlsx.js'

const parse = (rows: Cell[][], maxRows = 5000) => buildXlsx(rows).then((b) => parseProductsFile(b, { maxRows }))
const fail = async (p: Promise<unknown>) => (await p.then(() => null, (e) => e)) as ExcelError

describe('parseProductsFile', () => {
  it('lee filas con el número de fila real de Excel y valores crudos por columna', async () => {
    const { rows } = await parse(sheet(unitRow('A1'), pesoRow('B2')))
    expect(rows).toHaveLength(2)
    expect(rows[0]!.row).toBe(2)
    expect(rows[0]!.raw).toMatchObject({ codigo: 'A1', categoria: 'Lacteos', tipo: 'unitario', precio: 1000, cantidad: 5, distribuidor: 'Sur' })
    expect(rows[1]!.row).toBe(3)
    expect(rows[1]!.raw).toMatchObject({ codigo: 'B2', categoria: 'Fiambres', precio_100g: 800 })
  })

  it('tolera encabezados con mayúsculas, tildes, espacios y guiones', async () => {
    const header = ['Código', 'NOMBRE', 'Marca', 'Categoría', 'Tipo', 'Precio', 'Precio 100g', 'precio-250g', 'Precio Costo', 'Cantidad']
    const { rows } = await parse([header, ['A1', 'X', 'M', 'Fiambres', 'pesable', null, 1, 2, 3, 4]])
    expect(rows[0]!.raw).toMatchObject({ codigo: 'A1', precio_100g: 1, precio_250g: 2, precio_costo: 3, cantidad: 4 })
  })

  it('omite filas vacías y columnas desconocidas, y conserva la numeración', async () => {
    const { rows } = await parse([[...HEADERS, 'comentarios'], [], [...unitRow('A1'), 'hola'], [null, null], [...unitRow('A2'), 'x']])
    expect(rows.map((r) => r.row)).toEqual([3, 5])
    expect(rows[0]!.raw).not.toHaveProperty('comentarios')
  })

  it('usa el valor en caché de una fórmula (no la evalúa) y el texto de celdas enriquecidas', async () => {
    const { rows } = await parse(sheet(unitRow('A1', { precio: { formula: 'SUM(1,2)', result: 3 }, nombre: { formula: 'HYPERLINK("http://x","y")', result: 'y' } })))
    expect(rows[0]!.raw.precio).toBe(3)
    expect(rows[0]!.raw.nombre).toBe('y')
  })

  it('acepta el encabezado "costo" de la planilla (alias de precio_costo)', async () => {
    const hdr = HEADERS.map((h) => (h === 'precio_costo' ? 'costo' : h))
    const { rows } = await parse([hdr, unitRow('A1')])
    expect(rows[0]!.raw.precio_costo).toBe(600)
  })

  it('la columna "costo" ya no es obligatoria: puede faltar y el costo queda ausente', async () => {
    const idx = HEADERS.indexOf('precio_costo')
    const hdr = HEADERS.filter((h) => h !== 'precio_costo')
    const { rows } = await parse([hdr, unitRow('A1').filter((_, i) => i !== idx)])
    expect(rows).toHaveLength(1)
    expect(rows[0]!.raw.precio_costo ?? null).toBeNull()
    // las demás columnas obligatorias siguen exigiéndose
    const err = await fail(parse([hdr.filter((h) => h !== 'cantidad'), unitRow('A1').slice(0, 5)]))
    expect(err.code).toBe('MISSING_COLUMN')
  })

  it('celdas de costo vacías llegan vacías y un guion llega como "-" (la interpretación es de la validación)', async () => {
    const { rows } = await parse(sheet(unitRow('A1', { precio_costo: null }), unitRow('A2', { precio_costo: '-' }), unitRow('A3', { precio_costo: 0 })))
    expect(rows).toHaveLength(3)
    expect(rows[0]!.raw.precio_costo ?? null).toBeNull()
    expect(String(rows[1]!.raw.precio_costo).trim()).toBe('-')
    expect(rows[2]!.raw.precio_costo).toBe(0)
  })

  it('la plantilla conserva la columna costo', async () => {
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load((await buildTemplate(SEED_CATEGORIES)) as any)
    const header = (wb.getWorksheet('Productos')!.getRow(1).values as string[]).slice(1)
    expect(header).toContain('costo')
  })

  it('devuelve los precios tal cual vienen: descartar los que no corresponden depende de la categoría y lo hace la importación', async () => {
    const { rows } = await parse(sheet(pesoRow('P1', { precio: 999 }), unitRow('U1', { precio_100g: 10, precio_250g: 20 })))
    expect(rows[0]!.raw).toMatchObject({ categoria: 'Fiambres', precio: 999, precio_100g: 800, precio_250g: 1900 })
    expect(rows[1]!.raw).toMatchObject({ categoria: 'Lacteos', precio: 1000, precio_100g: 10, precio_250g: 20 })
  })

  it('una planilla vieja sin "categoria" o sin "tipo" ⇒ MISSING_COLUMN con la columna que falta', async () => {
    const sinCategoria = await fail(parse([['nombre', 'marca', 'tipo', 'precio', 'precio_100g', 'precio_250g', 'costo', 'cantidad'], ['X', 'M', 'Unitario', 1, null, null, 1, 1]]))
    expect(sinCategoria.code).toBe('MISSING_COLUMN')
    expect(sinCategoria.message).toContain('categoria')
    const sinTipo = await fail(parse([['nombre', 'marca', 'categoria', 'precio', 'precio_100g', 'precio_250g', 'costo', 'cantidad'], ['X', 'M', 'Lacteos', 1, null, null, 1, 1]]))
    expect(sinTipo.code).toBe('MISSING_COLUMN')
    expect(sinTipo.message).toContain('tipo')
    expect(sinTipo.message).not.toContain('categoria')
  })

  it('la plantilla descargada tal cual no aporta filas (las precargadas con es_oferta FALSE no cuentan)', async () => {
    const err = await fail(parseProductsFile(await buildTemplate(SEED_CATEGORIES), { maxRows: 5000 }))
    expect(err.code).toBe('EMPTY_FILE')
  })

  it('en la plantilla, una fila con datos se lee aunque comparta fila precargada', async () => {
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load((await buildTemplate(SEED_CATEGORIES)) as any)
    const ws = wb.getWorksheet('Productos')!
    ws.getCell('B2').value = 'Jamón'; ws.getCell('C2').value = 'X'; ws.getCell('D2').value = 'Fiambres'
    ws.getCell('E2').value = 'Pesable'; ws.getCell('F2').value = 'Jamón cocido natural'; ws.getCell('H2').value = 800
    ws.getCell('I2').value = 1900; ws.getCell('J2').value = 500; ws.getCell('K2').value = 3
    const { rows } = await parseProductsFile(Buffer.from(await wb.xlsx.writeBuffer()), { maxRows: 5000 })
    expect(rows).toHaveLength(1)
    expect(rows[0]!.row).toBe(2)
    expect(rows[0]!.raw).toMatchObject({ nombre: 'Jamón', categoria: 'Fiambres', tipo: 'Pesable', descripcion: 'Jamón cocido natural', precio_100g: 800, precio_costo: 500, es_oferta: false })
  })

  it('la columna codigo es opcional', async () => {
    const hdr = HEADERS.filter((h) => h !== 'codigo')
    const { rows } = await parse([hdr, unitRow('A1').slice(1)])
    expect(rows).toHaveLength(1)
    expect(rows[0]!.raw.codigo).toBeUndefined()
  })

  it('solo lee la primera hoja', async () => {
    const buf = await buildXlsx(sheet(unitRow('A1')), { extraSheets: [sheet(unitRow('Z9'))] })
    expect((await parseProductsFile(buf, { maxRows: 100 })).rows).toHaveLength(1)
  })

  it('falta una columna requerida ⇒ MISSING_COLUMN con la lista', async () => {
    const e = await fail(parse([['codigo', 'nombre'], ['A', 'B']]))
    expect(e).toBeInstanceOf(ExcelError)
    expect(e.code).toBe('MISSING_COLUMN')
    expect(e.message).toContain('marca')
    expect(e.message).toContain('cantidad')
  })

  it('sin datos ⇒ EMPTY_FILE', async () => {
    expect((await fail(parse([HEADERS as Cell[]]))).code).toBe('EMPTY_FILE')
    expect((await fail(parse([]))).code).toBe('EMPTY_FILE')
  })

  it('más filas que el máximo ⇒ TOO_MANY_ROWS', async () => {
    const e = await fail(parse(sheet(unitRow('A1'), unitRow('A2'), unitRow('A3')), 2))
    expect(e.code).toBe('TOO_MANY_ROWS')
  })

  it('un archivo que no es xlsx ⇒ NOT_XLSX', async () => {
    expect((await fail(parseProductsFile(Buffer.from('<html>hola</html>'), { maxRows: 10 }))).code).toBe('NOT_XLSX')
    expect((await fail(parseProductsFile(Buffer.alloc(0), { maxRows: 10 }))).code).toBe('NOT_XLSX')
  })
})
