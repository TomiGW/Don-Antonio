import { Worker } from 'node:worker_threads'
import { normalizeKey } from '../domain/normalize.js'
import { ExcelError } from './errors.js'
import { inspectXlsxZip } from './zipcheck.js'

export { ExcelError } from './errors.js'

export const REQUIRED_COLUMNS = ['nombre', 'marca', 'tipo', 'precio', 'precio_100g', 'precio_250g', 'precio_costo', 'cantidad'] as const
export const OPTIONAL_COLUMNS = ['codigo', 'distribuidor', 'es_oferta'] as const
const KNOWN = new Set<string>([...REQUIRED_COLUMNS, ...OPTIONAL_COLUMNS])
const PARSE_TIMEOUT_MS = 30_000

export interface ParsedRow { row: number; raw: Record<string, unknown> }

/** La planilla usa `costo`; internamente el campo sigue siendo `precio_costo` (también se acepta ese encabezado). */
const HEADER_ALIASES: Record<string, string> = { costo: 'precio_costo' }
/** Nombre del encabezado tal como figura en la planilla (para los mensajes de error). */
const SHEET_NAME: Record<string, string> = { precio_costo: 'costo' }

const canonicalHeader = (h: unknown) => {
  if (typeof h !== 'string') return ''
  const k = normalizeKey(h).replace(/[\s-]+/g, '_')
  return HEADER_ALIASES[k] ?? k
}

/**
 * Según el tipo, se descartan los precios que no corresponden (si se cargaron por error):
 * pesable → se ignora `precio`; unitario → se ignoran `precio_100g` y `precio_250g`.
 */
function dropIrrelevantPrices(raw: Record<string, unknown>) {
  const tipo = typeof raw.tipo === 'string' ? normalizeKey(raw.tipo) : ''
  if (tipo === 'pesable') raw.precio = null
  else if (tipo === 'unitario') { raw.precio_100g = null; raw.precio_250g = null }
}

interface WorkerResult { ok: true; headers: unknown[]; rows: { row: number; values: unknown[] }[]; overflow: boolean }

function runWorker(buffer: Buffer, maxRows: number): Promise<WorkerResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.mjs', import.meta.url), {
      workerData: { buffer, maxRows },
      resourceLimits: { maxOldGenerationSizeMb: 384, maxYoungGenerationSizeMb: 32 },
    })
    const fail = () => reject(new ExcelError('PARSE_FAILED', 'No se pudo leer el archivo. Verificá que sea un Excel (.xlsx) sin daños.'))
    const timer = setTimeout(() => { void worker.terminate(); fail() }, PARSE_TIMEOUT_MS)
    worker.once('message', (m: WorkerResult | { ok: false }) => {
      clearTimeout(timer)
      void worker.terminate()
      m.ok ? resolve(m) : fail()
    })
    worker.once('error', () => { clearTimeout(timer); fail() }) // incluye ERR_WORKER_OUT_OF_MEMORY
    worker.once('exit', () => clearTimeout(timer))
  })
}

/**
 * Lee la planilla de productos: inspecciona el ZIP, parsea en un worker con memoria acotada, valida el
 * encabezado (columnas obligatorias) y devuelve cada fila con sus valores crudos (la validación fina la hace `domain/validation.ts`).
 */
export async function parseProductsFile(buffer: Buffer, opts: { maxRows: number }): Promise<{ rows: ParsedRow[] }> {
  inspectXlsxZip(buffer)
  const res = await runWorker(buffer, opts.maxRows)

  if (res.headers.length === 0) throw new ExcelError('EMPTY_FILE', 'El archivo no contiene productos para cargar.')

  const colIndex = new Map<string, number>()
  res.headers.forEach((h, i) => {
    const k = canonicalHeader(h)
    if (KNOWN.has(k) && !colIndex.has(k)) colIndex.set(k, i)
  })
  const missing = REQUIRED_COLUMNS.filter((c) => !colIndex.has(c))
  if (missing.length) {
    throw new ExcelError('MISSING_COLUMN', `Faltan columnas obligatorias en el archivo: ${missing.map((c) => SHEET_NAME[c] ?? c).join(', ')}.`)
  }
  if (res.overflow) throw new ExcelError('TOO_MANY_ROWS', `El archivo supera el máximo de ${opts.maxRows} productos por carga.`)
  if (res.rows.length === 0) throw new ExcelError('EMPTY_FILE', 'El archivo no contiene productos para cargar.')

  const rows = res.rows.map((r) => {
    const raw: Record<string, unknown> = {}
    for (const [col, i] of colIndex) raw[col] = r.values[i] ?? null
    dropIrrelevantPrices(raw)
    return { row: r.row, raw }
  })
  return { rows }
}
