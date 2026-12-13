import { ExcelError } from './errors.js'

export const MAX_UNCOMPRESSED_TOTAL = 40 * 1024 * 1024
export const MAX_UNCOMPRESSED_ENTRY = 30 * 1024 * 1024
const MAX_ENTRIES = 500

const NOT_XLSX = () => new ExcelError('NOT_XLSX', 'El archivo no es un Excel (.xlsx) válido.')

/**
 * Inspecciona el directorio central del ZIP SIN descomprimir nada: firma, estructura de un xlsx,
 * macros, rutas sospechosas y tamaño descomprimido declarado (defensa contra zip bombs).
 * La defensa definitiva es el límite de memoria del worker que luego parsea el archivo.
 */
export function inspectXlsxZip(buf: Buffer): void {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) throw NOT_XLSX()

  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw NOT_XLSX()
  const total = buf.readUInt16LE(eocd + 10)
  const cdSize = buf.readUInt32LE(eocd + 12)
  let off = buf.readUInt32LE(eocd + 16)
  if (total === 0xffff || cdSize === 0xffffffff || off === 0xffffffff) {
    throw new ExcelError('TOO_LARGE_UNCOMPRESSED', 'El archivo es demasiado grande una vez descomprimido.') // zip64
  }
  if (total > MAX_ENTRIES) throw new ExcelError('TOO_LARGE_UNCOMPRESSED', 'El archivo contiene demasiados componentes.')

  const names = new Set<string>()
  let sum = 0
  for (let n = 0; n < total; n++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) throw NOT_XLSX()
    const uncompressed = buf.readUInt32LE(off + 24)
    const nameLen = buf.readUInt16LE(off + 28)
    const extraLen = buf.readUInt16LE(off + 30)
    const commentLen = buf.readUInt16LE(off + 32)
    if (off + 46 + nameLen > buf.length) throw NOT_XLSX()
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen)
    if (uncompressed === 0xffffffff || uncompressed > MAX_UNCOMPRESSED_ENTRY) {
      throw new ExcelError('TOO_LARGE_UNCOMPRESSED', 'El archivo es demasiado grande una vez descomprimido.')
    }
    sum += uncompressed
    if (sum > MAX_UNCOMPRESSED_TOTAL) throw new ExcelError('TOO_LARGE_UNCOMPRESSED', 'El archivo es demasiado grande una vez descomprimido.')
    if (name.startsWith('/') || name.includes('..') || name.includes('\\')) throw NOT_XLSX()
    if (/vbaProject\.bin$/i.test(name) || /\.(exe|dll|js|vbs|bat|cmd|html?)$/i.test(name)) throw NOT_XLSX()
    names.add(name)
    off += 46 + nameLen + extraLen + commentLen
  }
  if (!names.has('[Content_Types].xml') || !names.has('xl/workbook.xml')) throw NOT_XLSX()
}
