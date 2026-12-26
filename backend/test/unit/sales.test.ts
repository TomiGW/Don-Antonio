import { describe, expect, it } from 'vitest'
import { priceLine, validateSaleInput } from '../../src/domain/sales.js'

const ok = (o: Record<string, unknown> = {}) => ({ items: [{ codigo: 'p-000001', cantidad: 2 }], forma_pago: 'debito', ...o })
const errorFields = (raw: Record<string, unknown>) => {
  const r = validateSaleInput(raw)
  return r.ok ? [] : r.errors.map((e) => `${e.field}:${e.code}`)
}

describe('validateSaleInput', () => {
  it('normaliza el código a mayúsculas y acepta cantidades numéricas en texto', () => {
    const r = validateSaleInput(ok({ items: [{ codigo: 'p-000001', cantidad: '3' }] }))
    expect(r).toMatchObject({ ok: true, value: { items: [{ codigo: 'P-000001', cantidad: 3 }], formaPago: 'debito', pagoClienteCents: null } })
  })
  it('efectivo convierte el pago a centavos (acepta coma)', () => {
    const r = validateSaleInput(ok({ forma_pago: 'efectivo', pago_cliente: '1234,5' }))
    expect(r).toMatchObject({ ok: true, value: { pagoClienteCents: 123450 } })
  })
  it('informa todos los errores juntos', () => {
    expect(errorFields({ items: [{ codigo: 'x y', cantidad: 0 }], forma_pago: 'cheque' })).toEqual(['codigo:INVALID', 'forma_pago:INVALID'])
    expect(errorFields({})).toEqual(['items:MISSING', 'forma_pago:MISSING'])
    expect(errorFields(ok({ forma_pago: 'efectivo' }))).toEqual(['pago_cliente:MISSING'])
    expect(errorFields(ok({ pago_cliente: 10 }))).toEqual(['pago_cliente:INVALID'])
  })
  it('rechaza cantidades no enteras o negativas y códigos repetidos', () => {
    expect(errorFields(ok({ items: [{ codigo: 'A', cantidad: 1.5 }] }))).toEqual(['cantidad:INVALID'])
    expect(errorFields(ok({ items: [{ codigo: 'A', cantidad: -1 }] }))).toEqual(['cantidad:INVALID'])
    expect(errorFields(ok({ items: [{ codigo: 'A', cantidad: 1 }, { codigo: 'a', cantidad: 1 }] }))).toEqual(['codigo:INVALID'])
  })
})

describe('priceLine', () => {
  it('unitario: precio por unidad × cantidad', () => {
    const p = { kind: 'unitario' as const, price_unit: '1500.00', price_100g: null, price_250g: null }
    expect(priceLine(p, 3)).toEqual({ unitCents: 150000, lineCents: 450000 })
  })
  it('pesable: precio de la línea según el tramo', () => {
    const p = { kind: 'pesable' as const, price_unit: null, price_100g: '800.00', price_250g: '760.00' }
    expect(priceLine(p, 150)).toEqual({ unitCents: 120000, lineCents: 120000 })
    expect(priceLine(p, 249)).toEqual({ unitCents: 199200, lineCents: 199200 })
    expect(priceLine(p, 250)).toEqual({ unitCents: 190000, lineCents: 190000 })
    expect(priceLine(p, 350)).toEqual({ unitCents: 266000, lineCents: 266000 })
    expect(priceLine(p, 500)).toEqual({ unitCents: 380000, lineCents: 380000 })
  })
  it('pesable: la línea se redondea al centavo', () => {
    const p = { kind: 'pesable' as const, price_unit: null, price_100g: '800.55', price_250g: '760.33' }
    expect(priceLine(p, 249).lineCents).toBe(199337)
    expect(priceLine(p, 250).lineCents).toBe(190083)
  })
})
