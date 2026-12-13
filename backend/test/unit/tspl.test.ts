import { describe, expect, it } from 'vitest'
import { buildLabelTspl, formatDateTime, formatMoney, sanitize, wrapName } from '../../src/printing/tspl.js'

const base = { nombre: 'Jamón cocido', codigo: 'P-000007', totalCents: 123450, fecha: new Date('2026-12-13T15:05:00Z') }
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
})
