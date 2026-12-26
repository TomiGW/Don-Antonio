import ExcelJS from 'exceljs'
import type { Category } from '../domain/categories.js'

const GREEN = 'FF356854'
const STRIPE = 'FFF6F8F9'
const WHITE = 'FFFFFFFF'
const HEADERS = ['codigo', 'nombre', 'marca', 'categoria', 'tipo', 'descripcion', 'precio', 'precio_100g', 'precio_250g', 'costo', 'cantidad', 'distribuidor', 'es_oferta']
const WIDTHS = [16, 22, 18, 18, 14, 30, 16, 21, 21, 22, 18, 21, 19]
/** Posición (1-based) de cada columna en la hoja (mismo orden que HEADERS). */
const COL = {
  codigo: 1, nombre: 2, marca: 3, categoria: 4, tipo: 5, descripcion: 6, precio: 7, precio_100g: 8, precio_250g: 9,
  costo: 10, cantidad: 11, distribuidor: 12, es_oferta: 13,
} as const
/** Filas con validación de datos en la plantilla (trae precargadas solo las primeras). */
const LAST_ROW = 1000
/** Filas de ejemplo precargadas (con `es_oferta` en FALSE). */
const PREFILLED_ROWS = 4
/** Hoja oculta con las categorías: el desplegable de `categoria` lee de ahí, así acepta cualquier cantidad de categorías. */
const LISTS_SHEET = 'Listas'

/** Producto activo listo para exportar (valores ya en el formato de la planilla). */
export interface ExportProduct {
  code: string
  name: string
  brand: string
  category: string | null
  kind: 'pesable' | 'unitario'
  description: string | null
  price_unit: string | number | null
  price_100g: string | number | null
  price_250g: string | number | null
  cost_price: string | number | null
  stock: number
  distributor: string | null
  is_offer: boolean
}

const num = (v: string | number | null): number | null => (v === null ? null : Number(v))

/**
 * Genera la plantilla Excel para la carga masiva (encabezados, listas desplegables, formatos y filas de ejemplo).
 * `categories` son las categorías vigentes del sistema: las nuevas aparecen en el desplegable al descargar la planilla.
 */
export function buildTemplate(categories: Category[]): Promise<Buffer> {
  return buildWorkbook(categories, null)
}

/**
 * Exporta los productos con el mismo formato que la plantilla (reimportable por la carga masiva).
 * Las filas se escriben en el orden recibido. Las validaciones cubren todas las filas exportadas.
 */
export function buildProductsExport(categories: Category[], products: ExportProduct[]): Promise<Buffer> {
  return buildWorkbook(categories, products)
}

/** Núcleo común: con `products` null arma la plantilla (filas de ejemplo); si no, vuelca esos productos. */
async function buildWorkbook(categories: Category[], products: ExportProduct[] | null): Promise<Buffer> {
  const lastRow = Math.max(LAST_ROW, (products?.length ?? 0) + 1)
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Productos', { views: [{ state: 'frozen', ySplit: 1 }] })

  ws.columns = HEADERS.map((header, i) => ({ header, key: header, width: WIDTHS[i] }))

  const border: Partial<ExcelJS.Borders> = {
    left: { style: 'thin', color: { argb: GREEN } }, right: { style: 'thin', color: { argb: GREEN } },
    top: { style: 'thin', color: { argb: GREEN } }, bottom: { style: 'thin', color: { argb: GREEN } },
  }
  const fill = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } })

  const head = ws.getRow(1)
  head.height = 22.5
  head.eachCell((c) => {
    c.font = { bold: true, color: { argb: WHITE } }
    c.fill = fill(GREEN)
    c.border = border
    c.alignment = { horizontal: 'left', vertical: 'middle' }
  })

  // Tipos de dato: texto para codigo/nombre/marca/categoria/descripcion/distribuidor, número para precios y cantidad.
  const TEXT_COLS = [COL.codigo, COL.nombre, COL.marca, COL.categoria, COL.tipo, COL.descripcion, COL.distribuidor]
  for (let r = 2; r <= lastRow; r++) {
    for (const c of TEXT_COLS) ws.getCell(r, c).numFmt = '@'
    for (let c = COL.precio; c <= COL.costo; c++) ws.getCell(r, c).numFmt = '#,##0.00'
    ws.getCell(r, COL.cantidad).numFmt = '0'
  }

  const dataRows = products ? products.length : PREFILLED_ROWS
  for (let i = 0; i < dataRows; i++) {
    const r = i + 2
    ws.getRow(r).height = 22.5
    const p = products?.[i]
    if (!p) ws.getCell(r, COL.es_oferta).value = false
    else {
      // Los textos se guardan como cadenas (nunca como fórmula): un "=..." queda como texto.
      const text: [number, string | null][] = [
        [COL.codigo, p.code], [COL.nombre, p.name], [COL.marca, p.brand], [COL.categoria, p.category],
        [COL.tipo, p.kind === 'pesable' ? 'Pesable' : 'Unitario'], [COL.descripcion, p.description], [COL.distribuidor, p.distributor],
      ]
      for (const [c, v] of text) if (v !== null && v !== '') ws.getCell(r, c).value = v
      const numbers: [number, number | null][] = [
        [COL.precio, num(p.price_unit)], [COL.precio_100g, num(p.price_100g)], [COL.precio_250g, num(p.price_250g)],
        [COL.costo, num(p.cost_price)], [COL.cantidad, p.stock],
      ]
      for (const [c, v] of numbers) if (v !== null) ws.getCell(r, c).value = v
      ws.getCell(r, COL.es_oferta).value = p.is_offer
    }
    for (let c = 1; c <= HEADERS.length; c++) {
      const cell = ws.getCell(r, c)
      cell.fill = fill(i % 2 === 0 ? WHITE : STRIPE)
      cell.border = border
      cell.alignment = { vertical: 'middle', horizontal: c === COL.es_oferta ? 'center' : undefined }
    }
  }

  // Lista de categorías en una hoja oculta; el desplegable apunta a ese rango (con al menos 1 fila para que la fórmula sea válida).
  const lists = wb.addWorksheet(LISTS_SHEET, { state: 'hidden' })
  categories.forEach((c, i) => { lists.getCell(i + 1, 1).value = c.nombre })
  const categoryRange = `${LISTS_SHEET}!$A$1:$A$${Math.max(categories.length, 1)}`

  for (let r = 2; r <= lastRow; r++) {
    ws.getCell(r, COL.categoria).dataValidation = {
      type: 'list', allowBlank: true, formulae: [categoryRange],
      showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Categoría', error: 'Elegí una categoría de la lista.',
    }
    ws.getCell(r, COL.tipo).dataValidation = {
      type: 'list', allowBlank: true, formulae: ['"Pesable,Unitario"'],
      showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Tipo', error: 'Elegí "Pesable" o "Unitario".',
    }
    // El costo es opcional: vacío, un número >= 0 o un guion "-" (sin costo).
    const costAddr = ws.getCell(r, COL.costo).address
    ws.getCell(r, COL.costo).dataValidation = {
      type: 'custom', allowBlank: true, formulae: [`OR(${costAddr}="-",AND(ISNUMBER(${costAddr}),${costAddr}>=0))`],
      showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Costo', error: 'Dejalo vacío, ingresá un número mayor o igual a 0 o un guion "-".',
    }
    for (let c = COL.precio; c < COL.costo; c++) {
      ws.getCell(r, c).dataValidation = {
        type: 'decimal', operator: 'greaterThanOrEqual', allowBlank: true, formulae: [0],
        showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Precio', error: 'Ingresá un número mayor o igual a 0.',
      }
    }
    ws.getCell(r, COL.cantidad).dataValidation = {
      type: 'whole', operator: 'greaterThanOrEqual', allowBlank: true, formulae: [0],
      showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Cantidad', error: 'Ingresá un número entero mayor o igual a 0.',
    }
    ws.getCell(r, COL.es_oferta).dataValidation = {
      type: 'list', allowBlank: true, formulae: ['"TRUE,FALSE"'],
      showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Es oferta', error: 'Elegí TRUE (es oferta) o FALSE (no es oferta).',
    }
  }

  const tiered = categories.filter((c) => c.tramos).map((c) => c.nombre).join(', ') || 'Fiambres'
  const help = wb.addWorksheet('Instrucciones')
  const lines = [
    'Completá una fila por producto en la hoja "Productos" (no borres ni renombres los encabezados).',
    'codigo: opcional (letras, números, punto, guion). Con código: si ya existe en el sistema se modifica ese producto (se actualizan sus datos y se SUMA la cantidad al stock); si no existe se crea con ese código.',
    'Sin código: si el nombre y la marca ya existen se modifica ese producto (el sistema te avisa su código); si no existen se crea uno nuevo con un código generado.',
    'categoria: obligatoria. Se elige de la lista desplegable (las categorías nuevas del sistema aparecen al descargar la planilla otra vez). descripcion: opcional.',
    'tipo: obligatorio, "Pesable" o "Unitario" (lista desplegable). Cualquier categoría puede tener productos pesables y unitarios.',
    'precio: sirve para los unitarios (precio por unidad) y para los pesables (precio por KILO).',
    `Excepción: los pesables de ${tiered} no usan "precio": completá precio_100g y precio_250g. Los dos son precios cada 100 g: precio_100g para menos de 250 g y precio_250g para 250 g o más.`,
    'Si se completan precios que no corresponden, se ignoran: en un pesable de ' + tiered + ' se descarta "precio"; en todos los demás casos se descartan "precio_100g" y "precio_250g".',
    'costo: opcional. En los unitarios es el costo por unidad; en los pesables es el costo de la PIEZA completa (no por kilo). El peso de la pieza, la merma y los % de ganancia se cargan en el sistema, no en la planilla (al importar se conservan).',
    'costo vacío = no se informa (en un producto existente conserva el costo actual); un guion "-" = dejar sin costo. cantidad: número entero natural (0 incluido). En los pesables es la cantidad de piezas/unidades en stock.',
    'distribuidor y es_oferta (TRUE/FALSE) son opcionales.',
    'Ejemplo unitario: P100 | Queso cremoso | La Serenísima | Lacteos | Unitario | Queso para untar 300 g | 1500 | | | 900 | 10 | Distribuidora Sur | FALSE',
    'Ejemplo fiambre pesable (por tramos): P200 | Jamón cocido | Paladini | Fiambres | Pesable | Jamón cocido natural | | 800 | 760 | 20000 | 3 | Distribuidora Norte | FALSE',
    'En los ejemplos pesables el costo es el de la pieza: un jamón de 4 kg que costó 20000 y una bolsa de pan de 10 kg que costó 25000.',
    'Ejemplo pesable por kilo: P300 | Pan de campo | Panadería Sol | Panificados | Pesable | Pan artesanal | 4500 | | | 25000 | 8 | Distribuidora Norte | FALSE',
  ]
  lines.forEach((l) => help.addRow([l]))
  help.getColumn(1).width = 140
  return Buffer.from(await wb.xlsx.writeBuffer())
}
