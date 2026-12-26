/**
 * Reglas de negocio de ventas: alta (descuenta stock de unitarios), historial, borrado (devuelve el stock),
 * métricas de los últimos 30 días y exportación a Excel. El SQL está en `repo.ts`; las rutas en `routes.ts`.
 */
import ExcelJS from 'exceljs'
import type { Db } from '../../db/db.js'
import { badRequest, invalidField, notFound, unprocessable } from '../../errors.js'
import { MAX_WEIGHT_G, MIN_WEIGHT_G, toCents } from '../../domain/labelPrice.js'
import { PAYMENT_LABEL, priceLine, validateSaleInput } from '../../domain/sales.js'
import type { Printer } from '../../printing/printer.js'
import { buildReceiptTspl, renderReceiptSvg, type ReceiptData } from '../../printing/receipt.js'
import { audit } from '../common/audit.js'
import { sendToPrinter } from '../common/print.js'
import * as productsRepo from '../products/repo.js'
import * as repo from './repo.js'

const STATS_DAYS = 30
const TOP_PRODUCTS = 5

const toMoney = (cents: number) => (cents / 100).toFixed(2)

/**
 * Alta de una venta. Bloquea los productos (en orden de código, para evitar interbloqueos), calcula los precios
 * con los valores vigentes y los guarda en la venta. Los unitarios descuentan stock (si no alcanza: 422
 * `INSUFFICIENT_STOCK` y no se guarda nada); los pesables se venden por gramos y no descuentan.
 */
export async function createSale(db: Db, actor: string, raw: Record<string, unknown>) {
  const parsed = validateSaleInput(raw)
  if (!parsed.ok) throw badRequest(parsed.errors[0]!.message, parsed.errors)
  const input = parsed.value

  return db.tx(async (q) => {
    const products = new Map<string, productsRepo.ProductRow>()
    for (const code of input.items.map((i) => i.codigo).sort()) {
      const product = await productsRepo.findActiveForUpdate(q, code)
      if (!product) throw notFound(`El producto '${code}' no existe.`)
      products.set(code, product)
    }

    let totalCents = 0
    const lines: repo.NewSaleItem[] = []
    for (const item of input.items) {
      const product = products.get(item.codigo)!
      if (product.kind === 'pesable') {
        if (item.cantidad < MIN_WEIGHT_G || item.cantidad > MAX_WEIGHT_G) {
          throw invalidField('cantidad', `El peso debe estar entre ${MIN_WEIGHT_G} g y ${MAX_WEIGHT_G / 1000} kg.`)
        }
      } else if (item.cantidad > product.stock) {
        throw unprocessable('INSUFFICIENT_STOCK',
          `No hay stock suficiente de '${product.name}' (${product.code}): disponible ${product.stock}, pedido ${item.cantidad}.`)
      }
      const { unitCents, lineCents } = priceLine(product, item.cantidad)
      totalCents += lineCents
      lines.push({
        productId: product.id, code: product.code, name: product.name, kind: product.kind, quantity: item.cantidad,
        unitPrice: toMoney(unitCents), lineTotal: toMoney(lineCents),
      })
    }

    let paid: string | null = null
    let change: string | null = null
    if (input.formaPago === 'efectivo') {
      if (input.pagoClienteCents! < totalCents) throw invalidField('pago_cliente', 'El pago del cliente es menor al total de la venta.')
      paid = toMoney(input.pagoClienteCents!)
      change = toMoney(input.pagoClienteCents! - totalCents)
    }

    const sale = await repo.insertSale(q, { total: toMoney(totalCents), method: input.formaPago, paid, change })
    const items = await repo.insertItems(q, sale.id, lines)

    for (const line of lines) {
      if (line.kind !== 'unitario') continue
      const product = products.get(line.code)!
      await productsRepo.insertEntry(q, {
        productId: product.id, distributorId: null, delta: -line.quantity, unitCost: product.cost_price, source: 'sale',
      })
      await productsRepo.addToStock(q, product.id, -line.quantity)
    }

    await audit(q, actor, 'sale.create', { venta: sale.code, total: Number(sale.total), forma_pago: input.formaPago, productos: items.length })
    return repo.toDto(sale, items)
  })
}

/** Historial paginado (más nuevas primero). */
export async function listSales(db: Db, opts: { limit: number; offset: number }) {
  const { rows, total } = await repo.pageOfSales(db, opts.limit, opts.offset)
  const items = await repo.itemsOf(db, rows.map((s) => s.id))
  return { items: rows.map((s) => repo.toDto(s, items.get(String(s.id)) ?? [])), total }
}

/**
 * Borra una venta (borrado lógico, previa reconfirmación en el frontend). Con `restoreStock` los unitarios vuelven
 * al stock con un movimiento `sale_reversal`; sin él no se registra movimiento ni cambia el stock. Los pesables no se tocan.
 */
export async function deleteSale(db: Db, actor: string, code: string, restoreStock: boolean) {
  return db.tx(async (q) => {
    const sale = await repo.findActiveForUpdate(q, code)
    if (!sale) throw notFound(`La venta '${code}' no existe.`)
    const lines = restoreStock ? (await repo.itemsOf(q, [sale.id])).get(String(sale.id)) ?? [] : []
    let restored = 0
    for (const line of lines) {
      if (line.kind !== 'unitario') continue
      // Se bloquea el producto (aunque esté eliminado) para sumar el stock sin carreras.
      const p = await q.query<{ cost_price: string | null }>('SELECT cost_price FROM products WHERE id = $1 FOR UPDATE', [line.product_id])
      await productsRepo.insertEntry(q, {
        productId: line.product_id, distributorId: null, delta: line.quantity, unitCost: p.rows[0]!.cost_price, source: 'sale_reversal',
      })
      await productsRepo.addToStock(q, line.product_id, line.quantity)
      restored += line.quantity
    }
    await repo.markDeleted(q, sale.id)
    await audit(q, actor, 'sale.delete', { venta: sale.code, devolver_stock: restoreStock, unidades_devueltas: restored })
    return { id: sale.code, unidades_devueltas: restored }
  })
}

/** Datos del comprobante a partir de lo guardado (nunca de lo que mande el cliente). 404 si no existe o está borrada. */
async function receiptData(db: Db, code: string): Promise<ReceiptData> {
  const sale = await repo.findActive(db, code)
  if (!sale) throw notFound(`La venta '${code}' no existe.`)
  const lines = (await repo.itemsOf(db, [sale.id])).get(String(sale.id)) ?? []
  return {
    codigo: sale.code,
    fecha: new Date(sale.sold_at),
    items: lines.map((i) => ({
      nombre: i.product_name, tipo: i.kind, cantidad: i.quantity,
      unitCents: toCents(i.unit_price), subtotalCents: toCents(i.line_total),
    })),
    totalCents: toCents(sale.total),
    formaPago: sale.payment_method,
    pagoCents: sale.amount_paid === null ? null : toCents(sale.amount_paid),
    vueltoCents: sale.change_given === null ? null : toCents(sale.change_given),
  }
}

/** Vista previa del comprobante de una venta. */
export async function previewReceipt(db: Db, code: string) {
  return { svg: renderReceiptSvg(await receiptData(db, code)) }
}

/** Imprime (o reimprime) el comprobante de una venta. Solo se audita si el envío salió bien. */
export async function printReceipt(db: Db, printer: Printer, actor: string, code: string, log: { error: (o: object, m: string) => void }) {
  const data = await receiptData(db, code)
  await sendToPrinter(printer, buildReceiptTspl(data), log, 'falló la impresión del comprobante',
    'No se pudo imprimir la factura. Revisá que la impresora esté encendida y conectada.')
  // El papel ya salió: un fallo al auditar no puede responder error (llevaría a imprimir otra copia).
  try {
    await audit(db, actor, 'receipt.print', { venta: data.codigo })
  } catch (e) {
    log.error({ err: e, venta: data.codigo }, 'comprobante impreso, pero falló el registro en la auditoría')
  }
  return { id: data.codigo, impreso: true as const }
}

/** Suma `days` a una fecha `YYYY-MM-DD` (aritmética en UTC: no hay horario de verano que mueva el día). */
function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Métricas de los últimos 30 días (incluye hoy): total, cantidad de ventas, ticket promedio, serie diaria y top 5. */
export async function salesStats(db: Db) {
  const today = await repo.today(db)
  const since = addDays(today, -(STATS_DAYS - 1))
  const [daily, top] = await Promise.all([repo.dailyTotals(db, since), repo.topProducts(db, since, TOP_PRODUCTS)])
  const byDay = new Map(daily.map((d) => [d.day, d]))
  const serie = Array.from({ length: STATS_DAYS }, (_, i) => {
    const day = addDays(since, i)
    const row = byDay.get(day)
    return { fecha: day, total: row ? Number(row.total) : 0, ventas: row ? Number(row.n) : 0 }
  })
  const total = Math.round(serie.reduce((s, d) => s + d.total * 100, 0)) / 100
  const ventas = serie.reduce((s, d) => s + d.ventas, 0)
  return {
    desde: since, hasta: today, total, ventas,
    ticket_promedio: ventas === 0 ? 0 : Math.round((total / ventas) * 100) / 100,
    serie,
    mas_vendidos: top.map((t) => ({ codigo: t.code, nombre: t.name, tipo: t.kind, cantidad: Number(t.quantity), facturacion: Number(t.revenue) })),
  }
}

const dateFormat = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short', timeZone: repo.TIME_ZONE })

/** Evita que Excel interprete un texto como fórmula (`= + - @`). */
const safeText = (s: string) => (/^[=+\-@]/.test(s) ? `'${s}` : s)

/** Cantidad legible: unidades, o gramos/kg en pesables. */
const quantityLabel = (i: repo.SaleItemRow) =>
  i.kind === 'unitario' ? String(i.quantity) : i.quantity >= 1000 ? `${i.quantity / 1000} kg` : `${i.quantity} g`

/** Planilla Excel con todo el historial de ventas (sin las borradas): una fila por venta. */
export async function exportSales(db: Db): Promise<Buffer> {
  const sales = await repo.allSales(db)
  const items = await repo.itemsOf(db, sales.map((s) => s.id))

  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Ventas', { views: [{ state: 'frozen', ySplit: 1 }] })
  ws.columns = [
    { header: 'Id de venta', key: 'id', width: 14 },
    { header: 'Fecha', key: 'fecha', width: 18 },
    { header: 'Productos vendidos', key: 'productos', width: 50 },
    { header: 'Precio de cada producto', key: 'precios', width: 50 },
    { header: 'Precio final', key: 'total', width: 16, style: { numFmt: '#,##0.00' } },
    { header: 'Forma de pago', key: 'pago', width: 16 },
    { header: 'Pago del cliente', key: 'pagado', width: 18, style: { numFmt: '#,##0.00' } },
    { header: 'Devolución', key: 'vuelto', width: 14, style: { numFmt: '#,##0.00' } },
  ]
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF356854' } }

  for (const s of sales) {
    const lines = items.get(String(s.id)) ?? []
    ws.addRow({
      id: s.code,
      fecha: dateFormat.format(new Date(s.sold_at)),
      productos: lines.map((i) => safeText(`${i.product_name} x ${quantityLabel(i)}`)).join('; '),
      precios: lines.map((i) => safeText(`${i.product_name}: ${Number(i.unit_price).toFixed(2)}`)).join('; '),
      total: Number(s.total),
      pago: PAYMENT_LABEL[s.payment_method],
      pagado: s.amount_paid === null ? null : Number(s.amount_paid),
      vuelto: s.change_given === null ? null : Number(s.change_given),
    })
  }
  return Buffer.from(await wb.xlsx.writeBuffer())
}
