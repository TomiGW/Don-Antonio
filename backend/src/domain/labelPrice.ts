/** Cálculo del valor de una etiqueta. Toda la aritmética es en centavos enteros (nunca float de dinero). */

export const MIN_WEIGHT_G = 100
export const MAX_WEIGHT_G = 50_000
/** Desde este peso se aplica el precio con descuento (`price_250g`), que también es por cada 100 g. */
export const TIER_250_FROM_G = 250

/** Datos de un producto necesarios para calcular su etiqueta (precios como string, tal como los devuelve la base). */
export interface PricedProduct {
  kind: 'pesable' | 'unitario'
  price_unit: string | null
  price_100g: string | null
  price_250g: string | null
}

export interface LabelPrice {
  /** Precio total en centavos. */
  totalCents: number
  /** Precio por kg en centavos (solo pesables). */
  kgCents: number | null
  /** Tramo aplicado (solo pesables con tramos): 100 = precio común, 250 = precio con descuento (desde 250 g). */
  tier: 100 | 250 | null
}

export const toCents = (v: string | null): number => Math.round(Number(v) * 100)

/**
 * Precio de una etiqueta. Unitario: su precio. Pesable con tramos (Fiambres): los dos precios son por cada 100 g;
 * se usa `price_100g` si el peso es < 250 g y `price_250g` (con descuento) si es ≥ 250 g. Total = peso × precio / 100.
 * Pesable sin tramos: su precio por kilo, proporcional al peso. `pesoG` es obligatorio para pesables.
 */
export function calcLabelPrice(p: PricedProduct, pesoG?: number): LabelPrice {
  if (p.kind === 'unitario') return { totalCents: toCents(p.price_unit), kgCents: null, tier: null }
  if (pesoG === undefined) throw new Error('peso requerido para pesables')
  // Pesable de una categoría sin tramos: `price_unit` es el precio por kilo y el total es proporcional al peso.
  if (p.price_100g === null) {
    const kgCents = toCents(p.price_unit)
    return { totalCents: Math.round((pesoG * kgCents) / 1000), kgCents, tier: null }
  }
  const tier = pesoG >= TIER_250_FROM_G ? 250 : 100
  const tierCents = toCents(tier === 250 ? p.price_250g : p.price_100g)
  return {
    totalCents: Math.round((pesoG * tierCents) / 100),
    kgCents: tierCents * 10,
    tier,
  }
}

/** Centavos → número con 2 decimales (para respuestas JSON). */
export const centsToNumber = (c: number) => c / 100
