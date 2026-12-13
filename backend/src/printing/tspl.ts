/** Generación de comandos TSPL para la SCH-370B (etiqueta 54 × 43 mm, 203 dpi ≈ 8 puntos/mm). */

export interface LabelData {
  nombre: string
  codigo: string
  pesoG?: number | null
  totalCents: number
  kgCents?: number | null
  fecha: Date
}

const TZ = 'America/Argentina/Buenos_Aires'
const LEFT = 12
const NAME_COLS = 25 // fuente "3" (16 pt de ancho) sobre 432 pt

/** Deja solo texto imprimible en latin1 (CP1252): sin comillas, barras ni caracteres de control → sin inyección TSPL. */
export function sanitize(s: string): string {
  let out = ''
  for (const ch of s.normalize('NFC')) {
    const c = ch.codePointAt(0)!
    if (c === 0x22 || c === 0x5c) out += "'"
    else if (c < 0x20 || (c >= 0x7f && c < 0xa0)) out += ' '
    else if (c > 0xff) out += '?'
    else out += ch
  }
  return out.replace(/\s+/g, ' ').trim()
}

export function formatMoney(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(Math.round(cents))
  const entero = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${sign}$ ${entero},${String(abs % 100).padStart(2, '0')}`
}

export function formatWeight(g: number): string {
  return g >= 1000 ? `${(g / 1000).toString().replace('.', ',')} kg` : `${g} g`
}

export function formatDateTime(d: Date): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('es-AR', {
      timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(d).map((x) => [x.type, x.value]),
  )
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`
}

/** Parte el nombre en hasta 2 líneas de `cols` caracteres, truncando con "...". */
export function wrapName(name: string, cols = NAME_COLS): string[] {
  const words = name.split(' ').filter(Boolean)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const word = w.length > cols ? w.slice(0, cols) : w
    if (!cur) cur = word
    else if ((cur + ' ' + word).length <= cols) cur += ' ' + word
    else { lines.push(cur); cur = word }
  }
  if (cur) lines.push(cur)
  if (lines.length <= 2) return lines
  const second = lines[1]!.slice(0, cols - 3).trimEnd() + '...'
  return [lines[0]!, second]
}

export function buildLabelTspl(d: LabelData): Buffer {
  const text = (x: number, y: number, font: string, content: string, mul = 1) =>
    `TEXT ${x},${y},"${font}",0,${mul},${mul},"${sanitize(content)}"`

  const cmds: string[] = [
    'SIZE 54 mm,43 mm',
    'GAP 5 mm,0 mm',
    'SPEED 5',
    'DENSITY 7',
    'DIRECTION 1',
    'CODEPAGE 1252',
    'CLS',
  ]
  const nameLines = wrapName(sanitize(d.nombre))
  nameLines.forEach((l, i) => cmds.push(text(LEFT, 12 + i * 30, '3', l)))

  let y = 80
  if (d.pesoG) { cmds.push(text(LEFT, y, '3', `Peso: ${formatWeight(d.pesoG)}`)); y += 34 }
  cmds.push(text(LEFT, y, '5', formatMoney(d.totalCents))); y += 62
  if (d.kgCents != null) { cmds.push(text(LEFT, y, '3', `Precio x kg: ${formatMoney(d.kgCents)}`)); y += 34 }
  cmds.push(text(LEFT, y, '2', formatDateTime(d.fecha))); y += 30
  cmds.push(text(LEFT, y, '3', `Cod: ${d.codigo}`))
  cmds.push('PRINT 1,1')

  return Buffer.from(cmds.join('\r\n') + '\r\n', 'latin1')
}
