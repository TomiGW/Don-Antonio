import { describe, expect, it } from 'vitest'
import { calcLabelPrice } from '../../src/domain/labelPrice.js'

const peso = { kind: 'pesable' as const, price_unit: null, price_100g: '800.00', price_250g: '760.00' }
const unit = { kind: 'unitario' as const, price_unit: '1500.50', price_100g: null, price_250g: null }

describe('calcLabelPrice', () => {
  // Los dos precios son por 100 g: `price_100g` con menos de 250 g y `price_250g` (con descuento) desde 250 g.
  it('100 g usa el precio normal (precio por kg = 10 × price_100g)', () => {
    expect(calcLabelPrice(peso, 100)).toEqual({ totalCents: 80000, kgCents: 800000, tier: 100 })
  })
  it('249 g sigue usando el precio normal', () => {
    expect(calcLabelPrice(peso, 249)).toEqual({ totalCents: 199200, kgCents: 800000, tier: 100 })
  })
  it('250 g ya usa el precio con descuento, también por 100 g (precio por kg = 10 × price_250g)', () => {
    expect(calcLabelPrice(peso, 250)).toEqual({ totalCents: 190000, kgCents: 760000, tier: 250 })
    expect(calcLabelPrice(peso, 251)).toEqual({ totalCents: 190760, kgCents: 760000, tier: 250 })
  })
  it('350 g, 500 g, 1 kg y el máximo de 50 kg', () => {
    expect(calcLabelPrice(peso, 350)).toEqual({ totalCents: 266000, kgCents: 760000, tier: 250 })
    expect(calcLabelPrice(peso, 500).totalCents).toBe(380000)
    expect(calcLabelPrice(peso, 1000).totalCents).toBe(760000)
    expect(calcLabelPrice(peso, 50_000).totalCents).toBe(38_000_000)
  })
  it('redondea el total al centavo en los dos tramos (medio centavo hacia arriba)', () => {
    const conCentavos = { ...peso, price_100g: '800.55', price_250g: '760.33' }
    expect(calcLabelPrice(conCentavos, 249)).toEqual({ totalCents: 199337, kgCents: 800550, tier: 100 }) // 199336,95
    expect(calcLabelPrice(conCentavos, 250)).toEqual({ totalCents: 190083, kgCents: 760330, tier: 250 }) // 190082,5
    expect(calcLabelPrice(conCentavos, 333)).toEqual({ totalCents: 253190, kgCents: 760330, tier: 250 }) // 253189,89
    expect(calcLabelPrice({ ...peso, price_250g: '1.01' }, 333).totalCents).toBe(336) // 336,33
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
