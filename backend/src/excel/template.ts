import ExcelJS from 'exceljs'

const GREEN = 'FF356854'
const STRIPE = 'FFF6F8F9'
const WHITE = 'FFFFFFFF'
const HEADERS = ['codigo', 'nombre', 'marca', 'tipo', 'precio', 'precio_100g', 'precio_250g', 'costo', 'cantidad', 'distribuidor', 'es_oferta']
/** Filas con validación de datos (la planilla trae precargadas solo las primeras). */
const LAST_ROW = 1000
/** Filas de ejemplo precargadas: tipo elegido y es_oferta en FALSE. */
const PREFILLED: ('Pesable' | 'Unitario')[] = ['Pesable', 'Pesable', 'Unitario', 'Unitario']

/** Genera la plantilla Excel para la carga masiva (encabezados, listas desplegables, formatos y filas de ejemplo). */
export async function buildTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Productos', { views: [{ state: 'frozen', ySplit: 1 }] })

  ws.columns = HEADERS.map((header, i) => ({ header, key: header, width: [16, 22, 18, 16, 16, 21, 21, 22, 18, 21, 19][i] }))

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

  // Tipos de dato: texto para codigo/nombre/marca/distribuidor, número para precios y cantidad.
  const TEXT_COLS = [1, 2, 3, 10]
  for (let r = 2; r <= LAST_ROW; r++) {
    for (const c of TEXT_COLS) ws.getCell(r, c).numFmt = '@'
    for (let c = 5; c <= 8; c++) ws.getCell(r, c).numFmt = '#,##0.00'
    ws.getCell(r, 9).numFmt = '0'
  }

  PREFILLED.forEach((tipo, i) => {
    const r = i + 2
    const row = ws.getRow(r)
    row.height = 22.5
    ws.getCell(r, 4).value = tipo
    ws.getCell(r, 11).value = false
    for (let c = 1; c <= HEADERS.length; c++) {
      const cell = ws.getCell(r, c)
      cell.fill = fill(i % 2 === 0 ? WHITE : STRIPE)
      cell.border = border
      cell.alignment = { vertical: 'middle', horizontal: c === 11 ? 'center' : undefined }
    }
  })

  for (let r = 2; r <= LAST_ROW; r++) {
    ws.getCell(r, 4).dataValidation = {
      type: 'list', allowBlank: true, formulae: ['"Pesable,Unitario"'],
      showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Tipo', error: 'Elegí "Pesable" o "Unitario".',
    }
    for (let c = 5; c <= 8; c++) {
      ws.getCell(r, c).dataValidation = {
        type: 'decimal', operator: 'greaterThanOrEqual', allowBlank: true, formulae: [0],
        showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Precio', error: 'Ingresá un número mayor o igual a 0.',
      }
    }
    ws.getCell(r, 9).dataValidation = {
      type: 'whole', operator: 'greaterThanOrEqual', allowBlank: true, formulae: [0],
      showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Cantidad', error: 'Ingresá un número entero mayor o igual a 0.',
    }
    ws.getCell(r, 11).dataValidation = {
      type: 'list', allowBlank: true, formulae: ['"TRUE,FALSE"'],
      showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Es oferta', error: 'Elegí TRUE (es oferta) o FALSE (no es oferta).',
    }
  }

  const help = wb.addWorksheet('Instrucciones')
  const lines = [
    'Completá una fila por producto en la hoja "Productos" (no borres ni renombres los encabezados).',
    'codigo: opcional (letras, números, punto, guion). Con código: si ya existe en el sistema se modifica ese producto (se actualizan sus datos y se SUMA la cantidad al stock); si no existe se crea con ese código.',
    'Sin código: si el nombre y la marca ya existen se modifica ese producto (el sistema te avisa su código); si no existen se crea uno nuevo con un código generado.',
    'tipo: "Pesable" o "Unitario" (se elige de la lista desplegable).',
    'precio: solo para unitarios. precio_100g y precio_250g: solo para pesables (obligatorios en ese caso).',
    'Si se completan precios que no corresponden al tipo, se ignoran: en un pesable se descarta "precio"; en un unitario se descartan "precio_100g" y "precio_250g".',
    'costo: obligatorio. cantidad: número entero natural (0 incluido). En pesables es la cantidad de piezas/unidades en stock.',
    'distribuidor y es_oferta (TRUE/FALSE) son opcionales.',
    'Ejemplo unitario: P100 | Queso cremoso | La Serenísima | Unitario | 1500 | | | 900 | 10 | Distribuidora Sur | FALSE',
    'Ejemplo pesable: P200 | Jamón cocido | Paladini | Pesable | | 800 | 1900 | 5000 | 3 | Distribuidora Norte | FALSE',
  ]
  lines.forEach((l) => help.addRow([l]))
  help.getColumn(1).width = 140
  return Buffer.from(await wb.xlsx.writeBuffer())
}
