import ExcelJS from 'exceljs'

export async function buildTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Productos')
  ws.addRow(['codigo', 'nombre', 'marca', 'tipo', 'precio', 'precio_100g', 'precio_250g', 'precio_costo', 'cantidad', 'distribuidor', 'es_oferta'])
  ws.getRow(1).font = { bold: true }
  ws.columns.forEach((c) => { c.width = 16 })

  const help = wb.addWorksheet('Instrucciones')
  const lines = [
    'Completá una fila por producto en la hoja "Productos" (no borres ni renombres los encabezados).',
    'codigo: opcional (letras, números, punto, guion). Con código: si ya existe en el sistema se modifica ese producto (se actualizan sus datos y se SUMA la cantidad al stock); si no existe se crea con ese código.',
    'Sin código: si el nombre y la marca ya existen se modifica ese producto (el sistema te avisa su código); si no existen se crea uno nuevo con un código generado.',
    'tipo: "pesable" o "unitario".',
    'precio: solo para unitarios. precio_100g y precio_250g: solo para pesables (obligatorios en ese caso).',
    'precio_costo: obligatorio. cantidad: número entero natural (0 incluido). En pesables es la cantidad de piezas/unidades en stock.',
    'distribuidor y es_oferta ("si"/"no") son opcionales.',
    'Ejemplo unitario: P100 | Queso cremoso | La Serenísima | unitario | 1500 | | | 900 | 10 | Distribuidora Sur | no',
    'Ejemplo pesable: P200 | Jamón cocido | Paladini | pesable | | 800 | 1900 | 5000 | 3 | Distribuidora Norte | no',
  ]
  lines.forEach((l) => help.addRow([l]))
  help.getColumn(1).width = 140
  return Buffer.from(await wb.xlsx.writeBuffer())
}
