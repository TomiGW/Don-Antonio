import { describe, expect, it } from 'vitest'
import { calcLabelPrice } from '../../src/domain/labelPrice.js'
import { MAX_PRICE_CENTS, suggestPrice, type PricingInput } from '../../src/domain/pricing.js'
import { priceLine } from '../../src/domain/sales.js'
import { pieceFieldsFor, validatePreviewInput, validateProductInput } from '../../src/domain/validation.js'
import { SEED_INDEX } from '../helpers/categories.js'

// Calculadora (docs/plan-calculadora.md §2). Unidades: centavos, gramos y centésimas de % (10% = 1000).
const input = (o: Partial<PricingInput> = {}): PricingInput => ({
  mode: 'tramos', costCents: 2_000_000, weightG: 4000, wasteBp: 1000,
  marginUnitBp: null, marginKgBp: 4000, marginLt250Bp: 6000, marginGte250Bp: 3000, ...o,
})

/** Producto pesable por tramos con los precios sugeridos, tal como lo devolvería la base. */
const tiered = (s = suggestPrice(input())) => ({
  kind: 'pesable' as const, price_unit: null,
  price_100g: (s.price100gCents! / 100).toFixed(2), price_250g: (s.price250gCents! / 100).toFixed(2),
})

describe('suggestPrice: tabla de ejemplos del plan', () => {
  it('unitario: costo 900 + 30% = 1170 (ignora peso y merma)', () => {
    const r = suggestPrice(input({ mode: 'unidad', costCents: 90_000, marginUnitBp: 3000 }))
    expect(r).toMatchObject({ priceCents: 117_000, costPerKgCents: null, price100gCents: null, missing: [] })
  })

  it('pan: pieza 25000 de 10 kg + 30% => costo/kg 2500 y 3250/kg', () => {
    const r = suggestPrice(input({ mode: 'kilo', costCents: 2_500_000, weightG: 10_000, wasteBp: null, marginKgBp: 3000 }))
    expect(r).toMatchObject({ priceCents: 325_000, costPerKgCents: 250_000, price100gCents: null, price250gCents: null, kgReferenceCents: null })
  })

  it('fiambre sin merma: 800 y 650 cada 100 g', () => {
    const r = suggestPrice(input({ wasteBp: null }))
    expect(r).toMatchObject({ price100gCents: 80_000, price250gCents: 65_000, costPerKgCents: 500_000 })
  })

  it('fiambre con merma 10% y kilo 60%: 5555.56, 888.89, 722.22, referencia 8888.89', () => {
    const r = suggestPrice(input({ marginKgBp: 6000 }))
    expect(r).toMatchObject({ costPerKgCents: 555_556, price100gCents: 88_889, price250gCents: 72_222, kgReferenceCents: 888_889 })
  })

  it('caso base con kilo 40%: referencia 7777.78 y el kilo no es un precio a guardar', () => {
    const r = suggestPrice(input())
    expect(r).toEqual({
      priceCents: null, price100gCents: 88_889, price250gCents: 72_222, kgReferenceCents: 777_778,
      costPerKgCents: 555_556, missing: [], outOfRange: [],
    })
  })
})

describe('la merma se aplica una sola vez', () => {
  it('888.89 y no 987.65 (aplicada dos veces); tampoco se suma (880)', () => {
    const r = suggestPrice(input())
    expect(r.price100gCents).toBe(88_889)
    expect(r.price100gCents).not.toBe(98_765)
    expect(r.price100gCents).not.toBe(88_000)
  })

  it('costo/kg con merma 10% divide: 5555.56, ni 5500 ni 6172.84', () => {
    expect(suggestPrice(input()).costPerKgCents).toBe(555_556)
  })

  it('cargar el costo por kilo ya con merma y pedir merma 0 da el mismo resultado (control de consistencia)', () => {
    // 4 kg con 10% de merma = 3,6 kg netos sin merma.
    const a = suggestPrice(input())
    const b = suggestPrice(input({ weightG: 3600, wasteBp: 0 }))
    expect(b).toEqual(a)
  })

  it('en cada modalidad pesable el factor es exactamente 1/(1-merma)', () => {
    for (const wasteBp of [0, 1, 500, 1000, 2500, 5000, 9000]) {
      const exact = 2_000_000 * 1000 / (4000 * (1 - wasteBp / 10_000))
      const r = suggestPrice(input({ mode: 'kilo', wasteBp, marginKgBp: 0 }))
      expect(Math.abs(r.priceCents! - exact), `merma ${wasteBp}`).toBeLessThanOrEqual(0.5 + 1e-6)
      expect(r.priceCents).toBe(r.costPerKgCents)
    }
  })

  it('no redondea en pasos intermedios: el kilo de referencia se calcula desde la pieza', () => {
    const r = suggestPrice(input({ marginKgBp: 6000 }))
    expect(r.kgReferenceCents).toBe(888_889) // 10 x 888.89 sería 8888.90
  })
})

describe('bordes de merma, peso y costo', () => {
  it('merma 0 y merma null son lo mismo', () => {
    expect(suggestPrice(input({ wasteBp: 0 }))).toEqual(suggestPrice(input({ wasteBp: null })))
  })
  it('merma 99,99%: el peso neto es 0,4 g; calcula sin dividir por cero', () => {
    const r = suggestPrice(input({ wasteBp: 9999, weightG: 4000 }))
    expect(r.costPerKgCents).toBeNull() // 50.000.000 $/kg supera el máximo
    expect(r.outOfRange).toContain('costo_kg')
    const chico = suggestPrice(input({ wasteBp: 9999, costCents: 100 }))
    expect(chico.costPerKgCents).toBe(250_000)
    expect(chico.outOfRange).toEqual([])
  })
  it('sin peso: se informa faltante y no hay ningún número', () => {
    const r = suggestPrice(input({ weightG: null }))
    expect(r).toMatchObject({ price100gCents: null, price250gCents: null, kgReferenceCents: null, costPerKgCents: null, missing: ['peso_pieza_kg'] })
  })
  it('sin costo ni márgenes: lista todo lo que falta', () => {
    const r = suggestPrice(input({ costCents: null, marginKgBp: null, marginLt250Bp: null, marginGte250Bp: null }))
    expect(r.missing).toEqual(['precio_costo', 'margen_menor_250_pct', 'margen_desde_250_pct', 'margen_kg_pct'])
  })
  it('costo 0 => precios 0, nunca NaN ni Infinity', () => {
    const r = suggestPrice(input({ costCents: 0 }))
    expect(r).toMatchObject({ costPerKgCents: 0, price100gCents: 0, price250gCents: 0, kgReferenceCents: 0 })
  })
  it('margen 0 = costo con merma', () => {
    expect(suggestPrice(input({ mode: 'kilo', marginKgBp: 0 })).priceCents).toBe(555_556)
  })
  it('supera el máximo: null y fuera_de_rango, sin afectar al resto', () => {
    const r = suggestPrice(input({ mode: 'unidad', costCents: MAX_PRICE_CENTS, marginUnitBp: 1 }))
    expect(r).toMatchObject({ priceCents: null, outOfRange: ['precio'] })
    expect(suggestPrice(input({ mode: 'unidad', costCents: MAX_PRICE_CENTS, marginUnitBp: 0 })).priceCents).toBe(MAX_PRICE_CENTS)
  })
  it('redondeo mitad hacia arriba', () => {
    expect(suggestPrice(input({ mode: 'unidad', costCents: 1, marginUnitBp: 5000 })).priceCents).toBe(2)
  })
})

describe('límite 249 / 250 g con los precios calculados (etiqueta y venta)', () => {
  const p = tiered()
  it.each([
    [249, 100, 221_334], [250, 250, 180_555], [251, 250, 181_277], [1000, 250, 722_220],
  ])('%i g usa el tramo %i y cuesta %i centavos', (grams, tier, total) => {
    expect(calcLabelPrice(p, grams)).toMatchObject({ tier, totalCents: total })
    expect(priceLine(p, grams)).toEqual({ unitCents: total, lineCents: total })
  })
  it('250 g sale menos que 249 g (descuento esperado)', () => {
    expect(calcLabelPrice(p, 250).totalCents).toBeLessThan(calcLabelPrice(p, 249).totalCents)
  })
  it('con la merma aplicada dos veces 249 g daría otro total', () => {
    expect(calcLabelPrice(p, 249).totalCents).not.toBe(Math.round(249 * 98_765 / 100))
  })
})

describe('pieceFieldsFor y validación de datos de pieza', () => {
  it('unitario ninguno; pesable por kilo 3; por tramos 5', () => {
    expect(pieceFieldsFor('unitario', 'single')).toEqual([])
    expect(pieceFieldsFor('pesable', null)).toEqual([])
    expect(pieceFieldsFor('pesable', 'single')).toEqual(['peso_pieza_kg', 'merma_pct', 'margen_kg_pct'])
    expect(pieceFieldsFor('pesable', 'tiers')).toHaveLength(5)
  })

  const product = (o: Record<string, unknown> = {}) => ({
    nombre: 'J', marca: 'M', categoria: 'Fiambres', tipo: 'pesable', precio_100g: 800, precio_250g: 760, cantidad: 1, ...o,
  })
  const check = (o: Record<string, unknown>) => validateProductInput(product(o), SEED_INDEX)

  it.each([
    ['peso_pieza_kg', [0, '0', -1, '1,2345', 1_000_000, 'abc', 1e-9, NaN, Infinity, true]],
    ['merma_pct', [100, '100', -0.01, 99.999, 'x', '10%']],
    ['margen_kg_pct', [-1, 10_000, '1.234']],
    ['margen_menor_250_pct', [-1, 10_000]],
    ['margen_desde_250_pct', [-1, 10_000]],
  ] as const)('%s rechaza valores fuera de rango o mal formados', (field, values) => {
    for (const v of values) {
      const r = check({ [field]: v })
      expect(r.ok, `${field}=${String(v)}`).toBe(false)
      if (!r.ok) expect(r.errors.map((e) => e.field)).toEqual([field])
    }
  })

  it('acepta bordes y coma decimal, y normaliza', () => {
    const r = check({ peso_pieza_kg: '0,001', merma_pct: '99,99', margen_kg_pct: 0, margen_menor_250_pct: 9999.99, margen_desde_250_pct: '30' })
    expect(r.ok && r.value).toMatchObject({ peso_pieza_kg: '0.001', merma_pct: '99.99', margen_kg_pct: '0.00', margen_menor_250_pct: '9999.99', margen_desde_250_pct: '30.00' })
    expect(check({ merma_pct: 0 }).ok).toBe(true)
  })

  it('ausente o "" no informa (undefined); null borra', () => {
    const r = check({ merma_pct: '', margen_kg_pct: null })
    expect(r.ok && r.value.merma_pct).toBeUndefined()
    expect(r.ok && r.value.peso_pieza_kg).toBeUndefined()
    expect(r.ok && r.value.margen_kg_pct).toBeNull()
  })

  it('un unitario rechaza datos de pieza', () => {
    const r = validateProductInput({ nombre: 'Q', marca: 'M', categoria: 'Lacteos', tipo: 'unitario', precio: 1, cantidad: 1, peso_pieza_kg: 4 }, SEED_INDEX)
    expect(r.ok).toBe(false)
  })

  it('un pesable por kilo rechaza márgenes por tramo', () => {
    const r = validateProductInput({ nombre: 'Pan', marca: 'M', categoria: 'Pastas', tipo: 'pesable', precio: 1, cantidad: 1, margen_menor_250_pct: 4 }, SEED_INDEX)
    expect(r.ok).toBe(false)
  })
})

describe('validatePreviewInput', () => {
  it('convierte a enteros y acepta coma', () => {
    const r = validatePreviewInput({ modalidad: 'tramos', precio_costo: '20000,00', peso_pieza_kg: '4', merma_pct: '10', margen_kg_pct: 40, margen_menor_250_pct: 60, margen_desde_250_pct: 30 })
    expect(r).toEqual({ ok: true, value: input() })
  })
  it('ignora (no valida) lo que la modalidad no usa', () => {
    const r = validatePreviewInput({ modalidad: 'unidad', precio_costo: 1, margen_pct: 1, peso_pieza_kg: 'basura', merma_pct: 500 })
    expect(r.ok && r.value).toMatchObject({ weightG: null, wasteBp: null })
  })
  it('costo "-" = sin costo; peso 0, merma 100 y modalidad inválida son errores', () => {
    const dash = validatePreviewInput({ modalidad: 'kilo', precio_costo: ' - ' })
    expect(dash.ok && dash.value.costCents).toBeNull()
    for (const bad of [{ modalidad: 'kilo', peso_pieza_kg: 0 }, { modalidad: 'kilo', merma_pct: 100 }, { modalidad: 'x' }, {}]) {
      expect(validatePreviewInput(bad).ok, JSON.stringify(bad)).toBe(false)
    }
  })
})
