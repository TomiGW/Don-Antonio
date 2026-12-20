import ExcelJS from 'exceljs'
import JSZip from 'jszip'

export const HEADERS = ['codigo', 'nombre', 'marca', 'categoria', 'tipo', 'descripcion', 'precio', 'precio_100g', 'precio_250g', 'precio_costo', 'cantidad', 'distribuidor', 'es_oferta']

export type Cell = string | number | boolean | null | undefined | { formula: string; result?: unknown } | Date

/** Arma un .xlsx en memoria. `rows` son arrays de celdas (la primera fila es el encabezado salvo que se indique). */
export async function buildXlsx(rows: Cell[][], opts: { sheetName?: string; extraSheets?: Cell[][][] } = {}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(opts.sheetName ?? 'Productos')
  for (const r of rows) ws.addRow(r as any[])
  for (const extra of opts.extraSheets ?? []) { const s = wb.addWorksheet('Otra'); for (const r of extra) s.addRow(r as any[]) }
  return Buffer.from(await wb.xlsx.writeBuffer())
}

export const unitRow = (codigo: string, o: Partial<Record<(typeof HEADERS)[number], Cell>> = {}): Cell[] => rowFrom({
  codigo, nombre: `Producto ${codigo}`, marca: 'Marca', categoria: 'Lacteos', tipo: 'unitario', descripcion: null, precio: 1000, precio_100g: null, precio_250g: null,
  precio_costo: 600, cantidad: 5, distribuidor: 'Sur', es_oferta: null, ...o,
})
export const pesoRow = (codigo: string, o: Partial<Record<(typeof HEADERS)[number], Cell>> = {}): Cell[] => rowFrom({
  codigo, nombre: `Fiambre ${codigo}`, marca: 'Marca', categoria: 'Fiambres', tipo: 'pesable', descripcion: null, precio: null, precio_100g: 800, precio_250g: 1900,
  precio_costo: 5000, cantidad: 2, distribuidor: 'Norte', es_oferta: null, ...o,
})
const rowFrom = (o: Record<string, Cell>): Cell[] => HEADERS.map((h) => o[h])

export const sheet = (...dataRows: Cell[][]) => [HEADERS as Cell[], ...dataRows]

/** Genera N filas válidas y distintas (para tests de volumen). */
export function manyRows(n: number, prefix = 'B'): Cell[][] {
  return Array.from({ length: n }, (_, i) => (i % 2 ? pesoRow : unitRow)(`${prefix}${i + 1}`, { nombre: `Item ${prefix}${i + 1}`, marca: `M${i % 50}` }))
}

/** Zip con la estructura mínima de un xlsx + una entrada extra (para simular bombas o macros). */
export async function zipWith(extra: Record<string, string | Buffer>, base?: Buffer): Promise<Buffer> {
  const zip = base ? await JSZip.loadAsync(base) : new JSZip()
  for (const [name, data] of Object.entries(extra)) zip.file(name, data)
  return Buffer.from(await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
}
