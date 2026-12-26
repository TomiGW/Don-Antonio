import type { PricePreview, PricePreviewInput } from '../api/products'

/**
 * Respuesta simulada de `price-preview` para los tests de UI (las fórmulas reales las cubre el backend):
 * alcanza con que sea coherente con los ejemplos del plan.
 */
export function previewSimulado(req: PricePreviewInput): PricePreview {
  const num = (t?: string) => (t === undefined ? null : Number(t.replace(',', '.')))
  const redondo = (n: number) => Math.round(n * 100) / 100
  const costo = num(req.precio_costo)!
  const peso = num(req.peso_pieza_kg)
  const costoKg = req.modalidad === 'unidad' || peso === null ? null : costo / (peso * (1 - (num(req.merma_pct) ?? 0) / 100))
  const con = (base: number | null, pct: number | null) => (base === null || pct === null ? null : redondo(base * (1 + pct / 100)))
  const faltan: string[] = []
  if (req.modalidad === 'tramos' && req.margen_menor_250_pct === undefined) faltan.push('margen_menor_250_pct')
  if (req.modalidad === 'tramos' && req.margen_desde_250_pct === undefined) faltan.push('margen_desde_250_pct')
  const por100 = costoKg === null ? null : costoKg * 0.1
  return {
    modalidad: req.modalidad,
    precio: req.modalidad === 'unidad' ? con(costo, num(req.margen_pct)) : req.modalidad === 'kilo' ? con(costoKg, num(req.margen_kg_pct)) : null,
    precio_100g: req.modalidad === 'tramos' ? con(por100, num(req.margen_menor_250_pct)) : null,
    precio_250g: req.modalidad === 'tramos' ? con(por100, num(req.margen_desde_250_pct)) : null,
    precio_kg_referencia: null,
    costo_kg: costoKg === null ? null : redondo(costoKg),
    faltan,
    fuera_de_rango: [],
  }
}
