/**
 * Etiquetas de precio: busca el producto, calcula el precio según el peso, y genera la vista previa (SVG)
 * o los comandos TSPL para la impresora. Detalle de la etiqueta: `docs/etiquetas.md`.
 */
import type { Db } from '../../db/db.js'
import { AppError, invalidField, missingField, notFound, unprocessable } from '../../errors.js'
import { MAX_WEIGHT_G, MIN_WEIGHT_G, calcLabelPrice, centsToNumber, type LabelPrice } from '../../domain/labelPrice.js'
import { buildLabelTspl, renderLabelSvg, type LabelData } from '../../printing/tspl.js'
import { PrinterError, type Printer } from '../../printing/printer.js'
import { audit } from '../common/audit.js'
import * as productsRepo from '../products/repo.js'
import type { ProductRow } from '../products/repo.js'

/** Cuerpo de la solicitud: `codigo` o `nombre` identifican el producto; `peso_g` es obligatorio para pesables. */
export interface LabelRequest { codigo?: string; nombre?: string; peso_g?: number }

/** Busca por código; si no viene, por nombre exacto (sin tildes/mayúsculas). Un nombre repetido es ambiguo. */
async function findProduct(db: Db, req: LabelRequest): Promise<ProductRow> {
  if (req.codigo) {
    const product = await productsRepo.findActiveByCode(db, req.codigo.toUpperCase())
    if (!product) throw notFound(`El producto '${req.codigo}' no existe.`)
    return product
  }
  const name = req.nombre?.trim()
  if (!name) throw missingField('nombre')
  const matches = await productsRepo.findActiveByName(db, name)
  if (matches.length === 0) throw notFound(`No se encontró un producto llamado '${name}'.`)
  if (matches.length > 1) throw unprocessable('AMBIGUOUS_PRODUCT', 'Hay más de un producto con ese nombre. Elegí uno de la lista.')
  return matches[0]!
}

/** Valida el peso (obligatorio y dentro de rango solo en pesables) y calcula el precio. */
function priceFor(product: ProductRow, req: LabelRequest): { pesoG: number | undefined; price: LabelPrice } {
  if (product.kind === 'unitario') return { pesoG: undefined, price: calcLabelPrice(product) }
  if (req.peso_g === undefined) throw missingField('peso_g')
  if (req.peso_g < MIN_WEIGHT_G || req.peso_g > MAX_WEIGHT_G) {
    throw invalidField('peso_g', `El peso debe estar entre ${MIN_WEIGHT_G} g y ${MAX_WEIGHT_G / 1000} kg.`)
  }
  return { pesoG: req.peso_g, price: calcLabelPrice(product, req.peso_g) }
}

/** Datos que se dibujan en la etiqueta (los mismos para imprimir y para la vista previa). */
function labelData(product: ProductRow, pesoG: number | undefined, price: LabelPrice, now: Date): LabelData {
  return { nombre: product.name, marca: product.brand, codigo: product.code, pesoG, totalCents: price.totalCents, kgCents: price.kgCents, fecha: now }
}

/** Precios de la respuesta, en pesos (la base calcula en centavos enteros). */
function pricesDto(price: LabelPrice) {
  return {
    precio: centsToNumber(price.totalCents),
    precio_kg: price.kgCents === null ? null : centsToNumber(price.kgCents),
  }
}

/**
 * Vista previa sin imprimir. En pesables `peso_g` es opcional: sin peso se devuelve solo el producto
 * (sin precio ni SVG), útil para que el formulario sepa si debe pedir el peso.
 */
export async function previewLabel(db: Db, req: LabelRequest, now: Date = new Date()) {
  const product = await findProduct(db, req)
  if (product.kind === 'pesable' && req.peso_g === undefined) {
    return { codigo: product.code, nombre: product.name, tipo: product.kind, peso_g: null, precio: null, precio_kg: null, svg: null }
  }
  const { pesoG, price } = priceFor(product, req)
  // El SVG se arma al vuelo y se devuelve en la respuesta: no se escribe en disco ni en la base.
  const svg = renderLabelSvg(labelData(product, pesoG, price, now))
  return { codigo: product.code, nombre: product.name, tipo: product.kind, peso_g: pesoG ?? null, ...pricesDto(price), svg }
}

/** Calcula, imprime en la impresora y deja registro en la auditoría. Si la impresora falla responde 502 `PRINTER_ERROR`. */
export async function printLabel(
  db: Db, printer: Printer, actor: string, req: LabelRequest,
  log: { error: (o: object, m: string) => void }, now: Date = new Date(),
) {
  const product = await findProduct(db, req)
  const { pesoG, price } = priceFor(product, req)
  try {
    await printer.print(buildLabelTspl(labelData(product, pesoG, price, now)))
  } catch (e) {
    log.error({ err: e instanceof PrinterError ? e.message : e }, 'falló la impresión de la etiqueta')
    throw new AppError(502, 'PRINTER_ERROR', 'No se pudo imprimir la etiqueta. Revisá que la impresora esté encendida y conectada.')
  }
  await audit(db, actor, 'label.print', { codigo: product.code, peso_g: pesoG ?? null, total: centsToNumber(price.totalCents) })
  return { codigo: product.code, nombre: product.name, peso_g: pesoG ?? null, ...pricesDto(price), impreso: true as const }
}
