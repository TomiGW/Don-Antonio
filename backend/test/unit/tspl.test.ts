import { describe, expect, it } from 'vitest'
import { buildLabelTspl, formatDateTime, formatMoney, FONT_DOTS, layoutLabel, renderLabelSvg, sanitize, wrapName } from '../../src/printing/tspl.js'

const base = { nombre: 'Jamón cocido', marca: 'Paladini', codigo: 'P-000007', totalCents: 123450, fecha: new Date('2026-12-13T15:05:00Z') }
const txt = (b: Buffer) => b.toString('latin1')

describe('tspl', () => {
  it('incluye la configuración de la SCH-370B', () => {
    const t = txt(buildLabelTspl(base))
    for (const l of ['SIZE 54 mm,43 mm', 'GAP 5 mm,0 mm', 'SPEED 5', 'DENSITY 7', 'CODEPAGE 1252', 'CLS', 'PRINT 1,1']) {
      expect(t).toContain(l + '\r\n')
    }
    expect(t.indexOf('CODEPAGE 1252')).toBeLessThan(t.indexOf('TEXT'))
  })

  it('codifica acentos y ñ como bytes latin1', () => {
    const b = buildLabelTspl({ ...base, nombre: 'Jamón ñandú' })
    expect(b.includes(Buffer.from([0xf3]))).toBe(true) // ó
    expect(b.includes(Buffer.from([0xf1]))).toBe(true) // ñ
    expect(b.includes(Buffer.from([0xfa]))).toBe(true) // ú
  })

  it('pesable: nombre, peso, total, precio por kg, fecha en Argentina y código', () => {
    const t = txt(buildLabelTspl({ ...base, pesoG: 350, kgCents: 760000 }))
    expect(t).toContain('"Jam\xf3n cocido"')
    expect(t).toContain('Peso: 350 g')
    expect(t).toContain('$ 1.234,50')
    expect(t).toContain('Precio x kg: $ 7.600,00')
    expect(t).toContain('13/12/2026 12:05') // 15:05Z = 12:05 en Buenos Aires
    expect(t).toContain('"Paladini"')
    expect(t).toContain('Cod: P-000007')
  })

  it('unitario: sin peso ni precio por kg', () => {
    const t = txt(buildLabelTspl(base))
    expect(t).not.toContain('Peso:')
    expect(t).not.toContain('Precio x kg')
  })

  it('no permite inyectar comandos TSPL por el nombre', () => {
    const t = txt(buildLabelTspl({ ...base, nombre: 'X"\r\nPRINT 99,99\r\nTEXT 0,0,"1",0,1,1,"hack' }))
    expect(t.split('\r\n').filter((l) => l.startsWith('PRINT'))).toEqual(['PRINT 1,1'])
    expect(t.split('\r\n').filter((l) => l.startsWith('TEXT')).every((l) => /^TEXT \d+,\d+,"\d",0,\d,\d,"[^"\\]*"$/.test(l))).toBe(true)
  })

  it('sanitize: € y puntuación tipográfica pasan a equivalentes latin1, nunca a comillas dobles', () => {
    expect(sanitize('5€ ‘a’ “b” c–d')).toBe("5EUR 'a' 'b' c-d")
    expect(sanitize('‚a‚ „b“ c—d e…')).toBe("'a' 'b' c-d e...")
    expect(sanitize('“”„‘’‚–—…€"\\')).not.toMatch(/["\\?]/)
    const t = txt(buildLabelTspl({ ...base, nombre: '”\r\nPRINT 9,9 “', marca: 'D’Oro – €' }))
    expect(t).toContain('"D\'Oro - EUR"')
    expect(t.split('\r\n').filter((l) => l.startsWith('PRINT'))).toEqual(['PRINT 1,1'])
    expect(t.split('\r\n').filter((l) => l.startsWith('TEXT')).every((l) => /^TEXT \d+,\d+,"\d",0,\d,\d,"[^"\\]*"$/.test(l))).toBe(true)
  })

  describe('wrapName con palabras más largas que la línea', () => {
    const word = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij' // 36 caracteres

    it('se parte en dos líneas sin perder letras', () => {
      expect(wrapName(word)).toEqual([word.slice(0, 25), word.slice(25)])
      expect(wrapName(word, 33)).toEqual([word.slice(0, 33), word.slice(33)])
      expect(wrapName('x'.repeat(50))).toEqual(['x'.repeat(25), 'x'.repeat(25)]) // justo dos líneas: sin "..."
    })

    it('el resto de la palabra comparte línea con lo que sigue', () => {
      expect(wrapName(`${word} fin`)).toEqual([word.slice(0, 25), `${word.slice(25)} fin`])
    })

    it('si no entra en dos líneas se marca con "..."', () => {
      for (const name of ['x'.repeat(51), `Queso ${word}`, `${word} ${word}`]) {
        const w = wrapName(name)
        expect(w, name).toHaveLength(2)
        expect(w[1]!.endsWith('...'), name).toBe(true)
        expect(w.every((l) => l.length <= 25), name).toBe(true)
      }
    })

    it('en la etiqueta usa dos líneas y sigue entrando en el papel', () => {
      const els = layoutLabel({ ...base, nombre: word, pesoG: 350, kgCents: 760000 })
      expect(els.slice(0, 2).map((e) => e.text)).toEqual([word.slice(0, 25), word.slice(25)])
      for (const e of els) {
        expect(e.x + e.text.length * FONT_DOTS[e.font].w).toBeLessThanOrEqual(432)
        expect(e.y).toBeGreaterThanOrEqual(0)
        expect(e.y + FONT_DOTS[e.font].h).toBeLessThanOrEqual(344)
      }
    })
  })

  it('helpers', () => {
    expect(sanitize('a"b\\c\u0007d')).toBe("a'b'c d")
    expect(formatMoney(5)).toBe('$ 0,05')
    expect(formatMoney(100000000)).toBe('$ 1.000.000,00')
    expect(formatDateTime(new Date('2026-01-02T03:04:00Z'))).toBe('02/01/2026 00:04')
    const w = wrapName('Queso de campo artesanal madurado con hierbas finas serranas')
    expect(w).toHaveLength(2)
    expect(w[1]!.endsWith('...')).toBe(true)
    expect(w.every((l) => l.length <= 25)).toBe(true)
  })

  describe('vista previa SVG', () => {
    const data = { ...base, pesoG: 350, kgCents: 760000 }

    it('usa el mismo layout que la impresión: un <text> por cada TEXT del TSPL, con el mismo texto', () => {
      const svg = renderLabelSvg(data)
      const els = layoutLabel(data)
      expect(svg.match(/<text /g)).toHaveLength(els.length)
      const tspl = txt(buildLabelTspl(data)).split('\r\n').filter((l) => l.startsWith('TEXT '))
      expect(tspl).toHaveLength(els.length)
      for (const e of els) {
        expect(tspl).toContain(`TEXT ${e.x},${e.y},"${e.font}",0,1,1,"${e.text}"`)
        expect(svg).toContain(`>${e.text.replace(/&/g, '&amp;')}</text>`)
      }
    })

    it('es un SVG de 54 × 43 mm (432 × 344 puntos) con todos los datos', () => {
      const svg = renderLabelSvg(data)
      expect(svg.startsWith('<svg ')).toBe(true)
      expect(svg).toContain('viewBox="0 0 432 344"')
      for (const s of ['Paladini', 'Peso: 350 g', '$ 1.234,50', 'Precio x kg: $ 7.600,00', '13/12/2026 12:05', 'Cod: P-000007']) {
        expect(svg).toContain(s)
      }
    })

    it('escapa XML: un nombre malicioso no puede inyectar etiquetas', () => {
      const svg = renderLabelSvg({ ...base, nombre: '<script>alert(1)</script> & <b>x</b>', marca: '</text><circle/>' })
      expect(svg).not.toContain('<script')
      expect(svg).not.toContain('<circle')
      expect(svg).not.toContain('<b>')
      expect(svg).toContain('&lt;script&gt;')
      expect(svg).toContain('&amp;')
    })

    const bounds = (els: ReturnType<typeof layoutLabel>) => ({
      top: Math.min(...els.map((e) => e.y)),
      bottom: Math.max(...els.map((e) => e.y + FONT_DOTS[e.font].h)),
    })

    it('todo el contenido entra en la etiqueta, con margen arriba y abajo', () => {
      const largo = 'Queso de campo artesanal madurado con hierbas finas serranas'
      for (const d of [data, base, { ...data, nombre: largo, marca: largo }, { ...base, marca: '' }]) {
        const { top, bottom } = bounds(layoutLabel(d))
        expect(top).toBeGreaterThanOrEqual(8)
        expect(bottom).toBeLessThanOrEqual(344 - 8)
      }
    })

    it('aprovecha el alto y queda centrado verticalmente', () => {
      for (const d of [data, base]) {
        const { top, bottom } = bounds(layoutLabel(d))
        expect(Math.abs(top - (344 - bottom))).toBeLessThanOrEqual(2) // márgenes arriba y abajo iguales
        expect(bottom - top).toBeGreaterThan(344 * (d === data ? 0.75 : 0.65)) // ocupa la mayor parte del alto (el unitario tiene menos líneas)
      }
    })

    it('la marca usa la fuente 3 (más grande que antes) y va entre el nombre y el peso', () => {
      const els = layoutLabel(data)
      const i = els.findIndex((e) => e.text === 'Paladini')
      expect(els[i]!.font).toBe('3')
      expect(els[i - 1]!.text).toBe('Jamón cocido')
      expect(els[i + 1]!.text).toBe('Peso: 350 g')
      expect(els.find((e) => e.text.startsWith('$'))!.font).toBe('5') // el precio no cambia de tamaño
    })

    it('una marca larga se recorta para no salirse de la etiqueta', () => {
      const m = layoutLabel({ ...data, marca: 'M'.repeat(60) }).find((e) => e.text.startsWith('MMM'))!
      expect(m.text.length).toBeLessThanOrEqual(25)
      expect(m.text.endsWith('...')).toBe(true)
    })
  })
})
