// Worker: parsea el xlsx fuera del event loop principal y con memoria acotada (resourceLimits).
// Es JS plano a propósito: Node puede cargarlo directo desde un Worker sin transpilar.
import { parentPort, workerData } from 'node:worker_threads'
import ExcelJS from 'exceljs'

function plain(v) {
  if (v === null || v === undefined) return null
  if (v instanceof Date) return v.toISOString()
  if (typeof v === 'object') {
    if ('error' in v) return { invalid: true }
    if ('result' in v) return plain(v.result) // fórmula: se usa el valor en caché, nunca se evalúa
    if ('formula' in v) return null
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('')
    if ('text' in v) return plain(v.text)
    return { invalid: true }
  }
  return v
}

const isBlank = (v) => v === null || (typeof v === 'string' && v.trim() === '')
const isFalse = (v) => v === false || v === 0 || (typeof v === 'string' && ['no', 'false', '0'].includes(v.trim().toLowerCase()))

try {
  const { buffer, maxRows } = workerData
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(Buffer.from(buffer))
  const ws = wb.worksheets[0]
  const headers = []
  const rows = []
  let overflow = false
  if (ws) {
    const first = ws.getRow(1)
    for (let c = 1; c <= first.cellCount; c++) headers.push(plain(first.getCell(c).value))
    const prefilled = headers.map((h) => {
      const k = typeof h === 'string' ? h.trim().toLowerCase().replace(/[\s-]+/g, '_') : ''
      return k === 'tipo' || k === 'es_oferta' ? k : null
    })
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      if (n === 1 || overflow) return
      const values = headers.map((_, i) => plain(row.getCell(i + 1).value))
      // Fila vacía: la planilla trae filas precargadas con `tipo` elegido y `es_oferta` en FALSE; eso no cuenta como dato.
      if (values.every((v, i) => isBlank(v) || (prefilled[i] === 'tipo') || (prefilled[i] === 'es_oferta' && isFalse(v)))) return
      if (rows.length >= maxRows) { overflow = true; return }
      rows.push({ row: n, values })
    })
  }
  parentPort.postMessage({ ok: true, headers, rows, overflow })
} catch (e) {
  parentPort.postMessage({ ok: false, message: String(e && e.message ? e.message : e) })
}
