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
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      if (n === 1 || overflow) return
      const values = headers.map((_, i) => plain(row.getCell(i + 1).value))
      if (values.every((v) => v === null || (typeof v === 'string' && v.trim() === ''))) return
      if (rows.length >= maxRows) { overflow = true; return }
      rows.push({ row: n, values })
    })
  }
  parentPort.postMessage({ ok: true, headers, rows, overflow })
} catch (e) {
  parentPort.postMessage({ ok: false, message: String(e && e.message ? e.message : e) })
}
