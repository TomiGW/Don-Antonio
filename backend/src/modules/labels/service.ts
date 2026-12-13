import type { Db } from '../../db/db.js'
import { AppError, badRequest, notFound, unprocessable } from '../../errors.js'
import { normalizeKey } from '../../domain/normalize.js'
import { invalidMsg, missingMsg } from '../../domain/validation.js'
import { MAX_WEIGHT_G, MIN_WEIGHT_G, calcLabelPrice, centsToNumber } from '../../domain/labelPrice.js'
import { buildLabelTspl, renderLabelSvg } from '../../printing/tspl.js'
import { PrinterError, type Printer } from '../../printing/printer.js'
import { audit } from '../common/audit.js'
import type { ProductRow } from '../products/repo.js'

export interface LabelRequest { codigo?: string; nombre?: string; peso_g?: number }

async function findProduct(db: Db, req: LabelRequest): Promise<ProductRow> {
  if (req.codigo) {
    const r = await db.query<ProductRow>('SELECT * FROM products WHERE code = $1 AND deleted_at IS NULL', [req.codigo.toUpperCase()])
    if (!r.rows[0]) throw notFound(`El producto '${req.codigo}' no existe.`)
    return r.rows[0]
  }
  const nombre = req.nombre?.trim()
  if (!nombre) throw badRequest(missingMsg('nombre'), [{ field: 'nombre', code: 'MISSING', message: missingMsg('nombre') }])
  const r = await db.query<ProductRow>(
    'SELECT * FROM products WHERE name_key = $1 AND deleted_at IS NULL ORDER BY id LIMIT 2', [normalizeKey(nombre)])
  if (r.rows.length === 0) throw notFound(`No se encontró un producto llamado '${nombre}'.`)
  if (r.rows.length > 1) throw unprocessable('AMBIGUOUS_PRODUCT', 'Hay más de un producto con ese nombre. Elegí uno de la lista.')
  return r.rows[0]!
}

function resolveLabel(p: ProductRow, req: LabelRequest) {
  const pesable = p.kind === 'pesable'
  if (pesable) {
    if (req.peso_g === undefined) throw badRequest(missingMsg('peso_g'), [{ field: 'peso_g', code: 'MISSING', message: missingMsg('peso_g') }])
    if (req.peso_g < MIN_WEIGHT_G || req.peso_g > MAX_WEIGHT_G) {
      const msg = `${invalidMsg('peso_g')} El peso debe estar entre ${MIN_WEIGHT_G} g y ${MAX_WEIGHT_G / 1000} kg.`
      throw badRequest(msg, [{ field: 'peso_g', code: 'INVALID', message: msg }])
    }
  }
  const pesoG = pesable ? req.peso_g! : undefined
  const price = calcLabelPrice(p, pesoG)
  return { pesable, pesoG, price }
}

/** `peso_g` es opcional en la vista previa de pesables: sin peso se devuelve solo el producto (sin precio ni SVG). */
export async function previewLabel(db: Db, req: LabelRequest, now: Date = new Date()) {
  const p = await findProduct(db, req)
  if (p.kind === 'pesable' && req.peso_g === undefined) {
    return { codigo: p.code, nombre: p.name, tipo: p.kind, peso_g: null, precio: null, precio_kg: null, svg: null }
  }
  const { pesoG, price } = resolveLabel(p, req)
  // El SVG se arma al vuelo y se devuelve en la respuesta: no se escribe en disco ni en la base.
  const svg = renderLabelSvg({
    nombre: p.name, marca: p.brand, codigo: p.code, pesoG, totalCents: price.totalCents, kgCents: price.kgCents, fecha: now,
  })
  return {
    codigo: p.code, nombre: p.name, tipo: p.kind, peso_g: pesoG ?? null,
    precio: centsToNumber(price.totalCents),
    precio_kg: price.kgCents === null ? null : centsToNumber(price.kgCents),
    svg,
  }
}

export async function printLabel(
  db: Db, printer: Printer, actor: string, req: LabelRequest,
  log: { error: (o: object, m: string) => void }, now: Date = new Date(),
) {
  const p = await findProduct(db, req)
  const { pesoG, price } = resolveLabel(p, req)
  const data = buildLabelTspl({
    nombre: p.name, marca: p.brand, codigo: p.code, pesoG, totalCents: price.totalCents, kgCents: price.kgCents, fecha: now,
  })
  try {
    await printer.print(data)
  } catch (e) {
    log.error({ err: e instanceof PrinterError ? e.message : e }, 'falló la impresión de la etiqueta')
    throw new AppError(502, 'PRINTER_ERROR', 'No se pudo imprimir la etiqueta. Revisá que la impresora esté encendida y conectada.')
  }
  await db.tx(async (q) => { await audit(q, actor, 'label.print', { codigo: p.code, peso_g: pesoG ?? null, total: centsToNumber(price.totalCents) }) })
  return {
    codigo: p.code, nombre: p.name, peso_g: pesoG ?? null,
    precio: centsToNumber(price.totalCents),
    precio_kg: price.kgCents === null ? null : centsToNumber(price.kgCents),
    impreso: true as const,
  }
}
