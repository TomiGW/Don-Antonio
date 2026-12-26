/**
 * Precio SUGERIDO a partir del costo y el recargo (calculadora). Es solo un estimativo: no escribe nada ni
 * interviene en el cobro (eso es `labelPrice.ts`).
 *
 * Aritmética entera (BigInt) con un único redondeo al final (mitad hacia arriba). Unidades de entrada:
 * costo en centavos, peso en gramos, merma y recargos en centésimas de % (10% = 1000).
 *
 *   unidad: precio = C * (10000 + G) / 10000
 *   por kilo:  C * 1000 * (10000 + G) / (W * (10000 - M))
 *   cada 100 g: C * 100 * (10000 + G) / (W * (10000 - M))
 *
 * En los pesables C es el costo de la pieza entera. La merma se aplica una sola vez: siempre se parte de
 * costo y peso de pieza, nunca de un valor ya redondeado.
 */

/** `unidad` = unitario; `kilo` = pesable con un precio por kilo; `tramos` = pesable por cada 100 g (Fiambres). */
export type PricingMode = 'unidad' | 'kilo' | 'tramos'
export const PRICING_MODES: readonly PricingMode[] = ['unidad', 'kilo', 'tramos']

export interface PricingInput {
  mode: PricingMode
  costCents: number | null
  weightG: number | null
  /** `null` = sin merma (0). */
  wasteBp: number | null
  marginUnitBp: number | null
  marginKgBp: number | null
  marginLt250Bp: number | null
  marginGte250Bp: number | null
}

export interface PriceSuggestion {
  /** Precio por unidad (`unidad`) o por kilo (`kilo`), en centavos. */
  priceCents: number | null
  /** Precio cada 100 g para menos de 250 g (`tramos`). */
  price100gCents: number | null
  /** Precio cada 100 g llevando 250 g o más (`tramos`). */
  price250gCents: number | null
  /** Precio por kilo solo de referencia (`tramos`): no es un precio que se guarde. */
  kgReferenceCents: number | null
  /** Costo por kilo ya con la merma (pesables). */
  costPerKgCents: number | null
  /** Datos que faltan para calcular algo (nombres de campo de la API). */
  missing: string[]
  /** Resultados que no se informan porque superan el precio máximo (nombres de campo de la respuesta). */
  outOfRange: string[]
}

/** 9.999.999,99 en centavos (mismo máximo que la validación de precios). */
export const MAX_PRICE_CENTS = 999_999_999

const HUNDRED_PCT = 10_000n

const divRound = (num: bigint, den: bigint) => (2n * num + den) / (2n * den)

export function suggestPrice(input: PricingInput): PriceSuggestion {
  const out: PriceSuggestion = {
    priceCents: null, price100gCents: null, price250gCents: null, kgReferenceCents: null, costPerKgCents: null,
    missing: [], outOfRange: [],
  }
  const { mode, costCents, weightG } = input
  if (costCents === null) out.missing.push('precio_costo')
  if (mode !== 'unidad' && weightG === null) out.missing.push('peso_pieza_kg')

  /** Calcula un resultado; `null` si faltan datos o supera el máximo. */
  const amount = (name: string, gramsPerUnit: number, marginBp: number): number | null => {
    if (costCents === null) return null
    let num = BigInt(costCents) * (HUNDRED_PCT + BigInt(marginBp))
    let den = HUNDRED_PCT
    if (mode !== 'unidad') {
      if (weightG === null) return null
      num *= BigInt(gramsPerUnit)
      den = BigInt(weightG) * (HUNDRED_PCT - BigInt(input.wasteBp ?? 0))
    }
    const cents = divRound(num, den)
    if (cents > BigInt(MAX_PRICE_CENTS)) { out.outOfRange.push(name); return null }
    return Number(cents)
  }
  const price = (name: string, field: string, gramsPerUnit: number, marginBp: number | null): number | null => {
    if (marginBp === null) { out.missing.push(field); return null }
    return amount(name, gramsPerUnit, marginBp)
  }

  if (mode === 'unidad') out.priceCents = price('precio', 'margen_pct', 1, input.marginUnitBp)
  else {
    out.costPerKgCents = amount('costo_kg', 1000, 0)
    if (mode === 'kilo') out.priceCents = price('precio', 'margen_kg_pct', 1000, input.marginKgBp)
    else {
      out.price100gCents = price('precio_100g', 'margen_menor_250_pct', 100, input.marginLt250Bp)
      out.price250gCents = price('precio_250g', 'margen_desde_250_pct', 100, input.marginGte250Bp)
      out.kgReferenceCents = price('precio_kg_referencia', 'margen_kg_pct', 1000, input.marginKgBp)
    }
  }
  return out
}
