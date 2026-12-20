import { describe, expect, it } from 'vitest'
import { calcLabelPrice } from '../../src/domain/labelPrice.js'

const peso = { kind: 'pesable' as const, price_unit: null, price_100g: '800.00', price_250g: '1900.00' }
const unit = { kind: 'unitario' as const, price_unit: '1500.50', price_100g: null, price_250g: null }

describe('calcLabelPrice', () => {
  it('100 g usa el tramo de 100 g', () => {
    expect(calcLabelPrice(peso, 100)).toEqual({ totalCents: 80000, kgCents: 800000, tier: 100 })
  })
  it('249 g sigue usando el precio de 100 g', () => {
    const r = calcLabelPrice(peso, 249)
    expect(r.tier).toBe(100)
    expect(r.totalCents).toBe(Math.round((249 * 80000) / 100))
  })
  it('250 g usa el tramo de 250 g (precio por kg = 4 × precio_250g)', () => {
    expect(calcLabelPrice(peso, 250)).toEqual({ totalCents: 190000, kgCents: 760000, tier: 250 })
  })
  it('1 kg y redondeo a centavos', () => {
    expect(calcLabelPrice(peso, 1000).totalCents).toBe(760000)
    expect(calcLabelPrice({ ...peso, price_250g: '1.01' }, 333).totalCents).toBe(Math.round((333 * 101) / 250))
  })
  it('pesable sin tramos: el precio es por kilo y el total es proporcional al peso', () => {
    const porKilo = { kind: 'pesable' as const, price_unit: '4500.00', price_100g: null, price_250g: null }
    expect(calcLabelPrice(porKilo, 1000)).toEqual({ totalCents: 450000, kgCents: 450000, tier: null })
    expect(calcLabelPrice(porKilo, 350)).toEqual({ totalCents: 157500, kgCents: 450000, tier: null })
    expect(calcLabelPrice(porKilo, 100).totalCents).toBe(45000) // sin tramos: 100 g no cambia la cuenta
    expect(calcLabelPrice({ ...porKilo, price_unit: '1.01' }, 333).totalCents).toBe(Math.round((333 * 101) / 1000))
  })
  it('unitario: precio fijo, sin precio por kg, ignora el peso', () => {
    expect(calcLabelPrice(unit, 500)).toEqual({ totalCents: 150050, kgCents: null, tier: null })
    expect(calcLabelPrice(unit)).toEqual({ totalCents: 150050, kgCents: null, tier: null })
  })
})
