import { describe, expect, it } from 'vitest'
import { buildReceiptTspl, layoutReceipt, renderReceiptSvg, type ReceiptData, type ReceiptElement } from '../../src/printing/receipt.js'
import { FONT_DOTS } from '../../src/printing/tspl.js'

type Item = ReceiptData['items'][number]

const unit = (o: Partial<Item> = {}): Item => ({ nombre: 'Queso cremoso', tipo: 'unitario', cantidad: 2, unitCents: 150000, subtotalCents: 300000, ...o })
const weighed = (o: Partial<Item> = {}): Item => ({ nombre: 'Jamón cocido', tipo: 'pesable', cantidad: 350, unitCents: 266000, subtotalCents: 266000, ...o })

const data = (o: Partial<ReceiptData> = {}): ReceiptData => ({
  codigo: 'V-000001', fecha: new Date('2026-12-13T15:05:00Z'), items: [unit(), weighed()],
  totalCents: 566000, formaPago: 'efectivo', pagoCents: 600000, vueltoCents: 34000, ...o,
})

const txt = (d: ReceiptData) => buildReceiptTspl(d).toString('latin1')
const lines = (d: ReceiptData) => txt(d).split('\r\n').filter(Boolean)
const texts = (d: ReceiptData) => layoutReceipt(d).elements.flatMap((e) => (e.kind === 'text' ? [e.text] : []))

const box = (e: ReceiptElement) => e.kind === 'bar'
  ? { x0: e.x, x1: e.x + e.w, y0: e.y, y1: e.y + e.h }
  : { x0: e.x, x1: e.x + e.text.length * FONT_DOTS[e.font].w, y0: e.y, y1: e.y + FONT_DOTS[e.font].h }

/** Todo dentro del área imprimible (x 16..544, y dentro del alto) y sin elementos encimados. */
function assertLayout(d: ReceiptData) {
  const { elements, height } = layoutReceipt(d)
  const boxes = elements.map(box)
  boxes.forEach((b, i) => {
    const what = JSON.stringify(elements[i])
    expect(b.x0, what).toBeGreaterThanOrEqual(16)
    expect(b.x1, what).toBeLessThanOrEqual(544)
    expect(b.y0, what).toBeGreaterThanOrEqual(0)
    expect(b.y1, what).toBeLessThanOrEqual(height)
  })
  const overlaps: string[] = []
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!, b = boxes[j]!
      if (a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1) overlaps.push(`${JSON.stringify(elements[i])} <> ${JSON.stringify(elements[j])}`)
    }
  }
  expect(overlaps).toEqual([])
}

const LONG = 'Queso de campo artesanal madurado con hierbas finas serranas y pimienta negra en grano'
const many = (n: number) => Array.from({ length: n }, (_, i) => (i % 2 ? weighed({ nombre: `${LONG} ${i}` }) : unit({ nombre: `Producto ${i}` })))

describe('comprobante: TSPL', () => {
  it('configura el rollo continuo de 72 mm, latin1 y CRLF, con CODEPAGE y CLS antes del primer texto', () => {
    const l = lines(data())
    expect(l[0]).toMatch(/^SIZE 72 mm,\d+ mm$/)
    for (const c of ['GAP 0 mm,0 mm', 'SPEED 5', 'DENSITY 7', 'DIRECTION 1,0', 'REFERENCE 0,0', 'SET TEAR ON', 'CODEPAGE 1252', 'CLS']) expect(l).toContain(c)
    expect(l.at(-1)).toBe('PRINT 1,1')
    const first = l.findIndex((x) => x.startsWith('TEXT') || x.startsWith('BAR'))
    expect(l.indexOf('CODEPAGE 1252')).toBeLessThan(first)
    expect(l.indexOf('CLS')).toBeLessThan(first)
    const b = buildReceiptTspl(data({ items: [unit({ nombre: 'Ñandú añejo' })] }))
    for (const byte of [0xd1, 0xfa, 0xf1, 0xc1]) expect(b.includes(Buffer.from([byte]))).toBe(true) // Ñ ú ñ Á
  })

  it.each([1, 20, 100])('con %i ítems el alto es dinámico, cubre todo el contenido y no hay solapes', (n) => {
    const d = data({ items: many(n) })
    assertLayout(d)
    const { height } = layoutReceipt(d)
    const mm = Number(/^SIZE 72 mm,(\d+) mm/.exec(txt(d))![1])
    expect(mm * 8).toBeGreaterThanOrEqual(height)
    // el papel en puntos reales (203 dpi) no corta el último elemento
    const bottom = Math.max(...layoutReceipt(d).elements.map((e) => box(e).y1))
    expect((mm * 203) / 25.4).toBeGreaterThanOrEqual(bottom)
  })

  it('el alto crece con la cantidad de ítems', () => {
    const [a, b, c] = [1, 20, 100].map((n) => layoutReceipt(data({ items: many(n) })).height)
    expect(a).toBeLessThan(b!)
    expect(b).toBeLessThan(c!)
  })

  it('el trabajo de una venta máxima (100 ítems) entra en los 2048 KB de la impresora', () => {
    const d = data({ items: Array.from({ length: 100 }, (_, i) => weighed({ nombre: `${LONG} ${i}`, subtotalCents: 9_999_999_999 })) })
    expect(72 * layoutReceipt(d).height).toBeLessThan(2048 * 1024) // bitmap: 576 puntos = 72 bytes por fila
  })

  it('importes grandes (hasta $ 999.999.999,99) no se salen ni se enciman', () => {
    for (const cents of [99_999_999, 9_999_999_999, 99_999_999_999]) {
      assertLayout(data({
        items: [unit({ cantidad: 1_000_000, unitCents: 1_000_000_000, subtotalCents: cents })],
        totalCents: cents, pagoCents: cents, vueltoCents: 0,
      }))
    }
  })

  it.each([
    [100_000_000_000, '$ 1.000.000.000,00'],
    [999_999_999_999, '$ 9.999.999.999,99'], // máximo de la columna numeric(12,2)
    [1_000_000_000_000, '$ 10.000.000.000,00'],
    [100_000_000_000_000, '$ 1.000.000.000.000,00'], // 22 caracteres: ocupa todo el ancho
  ])('TOTAL de 17+ caracteres (%i centavos) baja de línea y no se encima', (cents, text) => {
    const d = data({ totalCents: cents, pagoCents: cents, vueltoCents: 0 })
    assertLayout(d)
    const els = layoutReceipt(d).elements.filter((e) => e.kind === 'text')
    const label = els.find((e) => e.text === 'TOTAL')!
    const amount = els.find((e) => e.text === text && e.font === '4')!
    expect(amount.y).toBeGreaterThanOrEqual(label.y + FONT_DOTS[label.font].h)
  })

  it('TOTAL de hasta 16 caracteres queda en la línea de la etiqueta', () => {
    for (const cents of [566_000, 99_999_999_999]) {
      const els = layoutReceipt(data({ totalCents: cents })).elements.filter((e) => e.kind === 'text')
      const i = els.findIndex((e) => e.text === 'TOTAL')
      expect(els[i + 1]!.y).toBeLessThan(els[i]!.y + FONT_DOTS['4'].h)
    }
  })

  it('una palabra más larga que la línea se parte sin perder letras', () => {
    const word = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmn' // 40 caracteres
    const d = data({ items: [unit({ nombre: word })] })
    assertLayout(d)
    const t = texts(d)
    expect(t).toContain(word.slice(0, 33))
    expect(t).toContain(word.slice(33))
  })

  it('cantidad y precio largos bajan el subtotal a otra línea', () => {
    const d = data({ items: [unit({ cantidad: 1_000_000, unitCents: 999_999_999, subtotalCents: 99_999_999_999 })] })
    const els = layoutReceipt(d).elements.filter((e) => e.kind === 'text')
    const detail = els.find((e) => e.text.startsWith('1000000 x'))!
    const amount = els.find((e) => e.text === '$ 999.999.999,99')!
    expect(amount.y).toBeGreaterThan(detail.y)
  })

  it('nombres sin espacios o larguísimos se cortan dentro del papel (máximo 2 líneas)', () => {
    const d = data({ items: [unit({ nombre: 'M'.repeat(200) }), unit({ nombre: LONG })] })
    assertLayout(d)
    const t = texts(d)
    expect(t).toContain('M'.repeat(33))
    expect(t.some((x) => x.endsWith('...'))).toBe(true)
  })
})

describe('comprobante: contenido', () => {
  it('incluye negocio, leyenda no fiscal, código, fecha de la venta en Buenos Aires y los importes', () => {
    const t = texts(data())
    for (const s of ['Don Antonio', 'Comprobante de venta', 'NO VÁLIDO COMO FACTURA', 'V-000001', '13/12/2026 12:05',
      'Queso cremoso', '2 x $ 1.500,00', '$ 3.000,00', 'TOTAL', '$ 5.660,00', 'Forma de pago', 'Efectivo', 'Paga con', '$ 6.000,00', 'Vuelto', '$ 340,00']) {
      expect(t).toContain(s)
    }
  })

  it('pesable: muestra el peso y el subtotal guardado, sin multiplicar gramos por precio', () => {
    const t = texts(data({ items: [weighed(), weighed({ cantidad: 1500, unitCents: 1140000, subtotalCents: 1140000 })] }))
    expect(t).toContain('350 g')
    expect(t).toContain('1,5 kg')
    expect(t).toContain('$ 2.660,00')
    expect(t).toContain('$ 11.400,00')
    expect(t.some((x) => x.includes(' x $'))).toBe(false)
  })

  it('transferencia y débito no muestran pago ni vuelto', () => {
    for (const [formaPago, label] of [['transferencia', 'Transferencia'], ['debito', 'Débito']] as const) {
      const t = texts(data({ formaPago, pagoCents: null, vueltoCents: null }))
      expect(t).toContain(label)
      expect(t).not.toContain('Paga con')
      expect(t).not.toContain('Vuelto')
    }
  })

  it('efectivo con pago exacto muestra vuelto $ 0,00', () => {
    expect(texts(data({ pagoCents: 566000, vueltoCents: 0 }))).toContain('$ 0,00')
  })
})

describe('comprobante: entradas maliciosas', () => {
  const evil = 'X"\r\nPRINT 99,99\r\nSIZE 1 mm,1 mm\r\nBAR 0,0,576,9999\\'

  it('un nombre o código no puede inyectar comandos TSPL', () => {
    const l = lines(data({ items: [unit({ nombre: evil })], codigo: 'V-1"\nCLS' }))
    expect(l.filter((x) => x.startsWith('PRINT'))).toEqual(['PRINT 1,1'])
    expect(l.filter((x) => x.startsWith('SIZE'))).toHaveLength(1)
    expect(l.filter((x) => x === 'CLS')).toHaveLength(1)
    for (const x of l.filter((s) => s.startsWith('TEXT'))) expect(x).toMatch(/^TEXT \d+,\d+,"[2-5]",0,1,1,"[^"\\\r\n]*"$/)
    for (const x of l.filter((s) => s.startsWith('BAR'))) expect(x).toMatch(/^BAR 16,\d+,528,2$/)
  })

  it('controles, separadores Unicode y caracteres fuera de latin1 quedan neutralizados', () => {
    const t = texts(data({ items: [unit({ nombre: 'a\u0000b\u001bc\u2028d\u0085e 🧀' })] }))
    expect(t).toContain('a b c?d e ?')
  })

  it('€, comillas tipográficas y guion salen legibles en TSPL y SVG, sin romper el comando', () => {
    const d = data({ items: [unit({ nombre: 'Pan d’Oro “A” – 5€' }), unit({ nombre: '”\r\nPRINT 9,9 “' })] })
    expect(texts(d)).toContain("Pan d'Oro 'A' - 5EUR")
    expect(txt(d)).toContain('"Pan d\'Oro \'A\' - 5EUR"')
    expect(renderReceiptSvg(d)).toContain('Pan d&apos;Oro &apos;A&apos; - 5EUR')
    expect(lines(d).filter((x) => x.startsWith('PRINT'))).toEqual(['PRINT 1,1'])
    for (const x of lines(d).filter((s) => s.startsWith('TEXT'))) expect(x).toMatch(/^TEXT \d+,\d+,"[2-5]",0,1,1,"[^"\\\r\n]*"$/)
  })

  it('el SVG escapa XML', () => {
    const svg = renderReceiptSvg(data({ items: [unit({ nombre: '</text><script>x</script>&' })] }))
    expect(svg).not.toContain('<script')
    expect(svg).toContain('&lt;script&gt;')
    expect(svg).toContain('&amp;')
  })
})

describe('comprobante: vista previa SVG', () => {
  it('usa el mismo layout que la impresión', () => {
    const d = data({ items: many(5) })
    const { elements, height } = layoutReceipt(d)
    const svg = renderReceiptSvg(d)
    const bars = elements.filter((e) => e.kind === 'bar')
    expect(svg).toContain(`viewBox="0 0 576 ${height}"`)
    expect(svg.match(/<text /g)).toHaveLength(elements.length - bars.length)
    expect(svg.match(/<rect x=/g)).toHaveLength(bars.length)
    expect(lines(d).filter((x) => x.startsWith('TEXT'))).toHaveLength(elements.length - bars.length)
  })
})
