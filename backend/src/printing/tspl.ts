/** Generación de comandos TSPL para la SCH-370B (etiqueta 54 × 43 mm, 203 dpi ≈ 8 puntos/mm). */

/** Datos que se dibujan en la etiqueta. Importes en centavos; `fecha` es el momento de impresión. */
export interface LabelData {
  nombre: string
  marca: string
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
  // Reemplazos legibles para caracteres habituales fuera de latin1 (las comillas tipográficas pasan a simples).
  const text = s.normalize('NFC').replace(/€/g, 'EUR').replace(/[‘’‚“”„]/g, "'").replace(/[–—]/g, '-').replace(/…/g, '...')
  for (const ch of text) {
    const c = ch.codePointAt(0)!
    if (c === 0x22 || c === 0x5c) out += "'"
    else if (c < 0x20 || (c >= 0x7f && c < 0xa0)) out += ' '
    else if (c > 0xff) out += '?'
    else out += ch
  }
  return out.replace(/\s+/g, ' ').trim()
}

/** 123456 centavos → "$ 1.234,56" */
export function formatMoney(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(Math.round(cents))
  const entero = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${sign}$ ${entero},${String(abs % 100).padStart(2, '0')}`
}

/** 750 → "750 g"; 1500 → "1,5 kg" */
export function formatWeight(g: number): string {
  return g >= 1000 ? `${(g / 1000).toString().replace('.', ',')} kg` : `${g} g`
}

/** Fecha y hora en Buenos Aires: "13/12/2026 14:30" */
export function formatDateTime(d: Date): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('es-AR', {
      timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(d).map((x) => [x.type, x.value]),
  )
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`
}

/** Parte el nombre en hasta 2 líneas de `cols` caracteres (las palabras más largas se parten); lo que no entra se marca con "...". */
export function wrapName(name: string, cols = NAME_COLS): string[] {
  const words = name.split(' ').filter(Boolean)
    .flatMap((w) => Array.from({ length: Math.ceil(w.length / cols) }, (_, i) => w.slice(i * cols, (i + 1) * cols)))
  const lines: string[] = []
  let cur = ''
  for (const word of words) {
    if (!cur) cur = word
    else if ((cur + ' ' + word).length <= cols) cur += ' ' + word
    else { lines.push(cur); cur = word }
  }
  if (cur) lines.push(cur)
  if (lines.length <= 2) return lines
  const second = lines[1]!.slice(0, cols - 3).trimEnd() + '...'
  return [lines[0]!, second]
}

/** Medidas de la etiqueta en puntos (203 dpi ≈ 8 puntos/mm). */
export const LABEL_W = 432
export const LABEL_H = 344

/** Fuentes internas de la impresora: ancho y alto de cada carácter en puntos. */
export const FONT_DOTS = {
  '2': { w: 12, h: 20 },
  '3': { w: 16, h: 24 },
  '4': { w: 24, h: 32 },
  '5': { w: 32, h: 48 },
} as const

export interface LabelElement { x: number; y: number; font: keyof typeof FONT_DOTS; text: string }

const MARGIN_MIN = 16 // margen mínimo arriba y abajo (2 mm)
const MAX_EXTRA_GAP = 16 // lo máximo que se agranda cada separación al repartir el espacio libre

/** Recorta con "..." para que entre en `cols` caracteres. */
const fit = (s: string, cols: number) => (s.length > cols ? s.slice(0, cols - 3).trimEnd() + '...' : s)

/**
 * Layout único de la etiqueta: lo usan tanto la impresión (TSPL) como la vista previa (SVG).
 * El alto sobrante se reparte entre las separaciones y el resto se divide arriba/abajo, de modo que el
 * contenido queda aprovechando el alto y centrado verticalmente.
 */
export function layoutLabel(d: LabelData): LabelElement[] {
  // [fuente, texto, separación base con el elemento siguiente]
  const rows: { font: LabelElement['font']; text: string; gap: number }[] = []
  const add = (font: LabelElement['font'], text: string, gap: number) => rows.push({ font, text: sanitize(text), gap })

  const nameLines = wrapName(sanitize(d.nombre))
  nameLines.forEach((l, i) => add('3', l, i < nameLines.length - 1 ? 6 : 4))
  if (d.marca.trim()) add('3', fit(sanitize(d.marca), NAME_COLS), 14)
  else rows[rows.length - 1]!.gap = 14
  if (d.pesoG) add('3', `Peso: ${formatWeight(d.pesoG)}`, 6)
  add('5', formatMoney(d.totalCents), 8)
  if (d.kgCents != null) add('3', `Precio x kg: ${formatMoney(d.kgCents)}`, 12)
  add('2', formatDateTime(d.fecha), 6)
  add('3', `Cod: ${d.codigo}`, 0)

  const content = rows.reduce((s, r) => s + FONT_DOTS[r.font].h + r.gap, 0) // el último gap es 0
  const free = Math.max(0, LABEL_H - content)
  const gaps = rows.length - 1
  const stretch = Math.min(MAX_EXTRA_GAP, gaps > 0 ? Math.floor(Math.max(0, free - 2 * MARGIN_MIN) / gaps) : 0)
  const top = Math.floor((free - stretch * gaps) / 2)

  let y = top
  return rows.map((r, i) => {
    const el: LabelElement = { x: LEFT, y, font: r.font, text: r.text }
    y += FONT_DOTS[r.font].h + r.gap + (i < gaps ? stretch : 0)
    return el
  })
}

/** Comando TSPL que dibuja un texto (ya sanitizado). */
export const textCommand = (e: LabelElement) => `TEXT ${e.x},${e.y},"${e.font}",0,1,1,"${e.text}"`

/** Comandos TSPL (en latin1) para imprimir una etiqueta de 54 × 43 mm. */
export function buildLabelTspl(d: LabelData): Buffer {
  const cmds: string[] = [
    'SIZE 54 mm,43 mm',
    'GAP 5 mm,0 mm',
    'SPEED 5',
    'DENSITY 7',
    'DIRECTION 1',
    'CODEPAGE 1252',
    'CLS',
    ...layoutLabel(d).map(textCommand),
    'PRINT 1,1',
  ]
  return Buffer.from(cmds.join('\r\n') + '\r\n', 'latin1')
}

const xmlEscape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!)

/** Texto SVG ajustado al ancho que ocuparía con la fuente interna de la impresora. */
export function svgText(e: LabelElement): string {
  const f = FONT_DOTS[e.font]
  return `<text x="${e.x}" y="${e.y + Math.round(f.h * 0.8)}" font-size="${Math.round(f.h * 0.95)}" textLength="${e.text.length * f.w}" lengthAdjust="spacingAndGlyphs">${xmlEscape(e.text)}</text>`
}

/** Hoja SVG blanca de `width` × `height` puntos con `body` dibujado en negro. */
export const svgPage = (width: number, height: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
  + `<rect width="${width}" height="${height}" fill="#fff"/>`
  + `<g font-family="Consolas, 'Courier New', monospace" fill="#000">${body}</g></svg>`

/** Vista previa aproximada de la etiqueta como SVG (se genera al vuelo, no se guarda). */
export function renderLabelSvg(d: LabelData): string {
  return svgPage(LABEL_W, LABEL_H, layoutLabel(d).map(svgText).join(''))
}
