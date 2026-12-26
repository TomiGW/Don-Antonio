import { useCallback, useEffect, useState } from 'react'
import { previewPrice, type Modalidad, type PricePreview, type PricePreviewInput, type Producto } from '../api/products'
import { errorMessage } from '../utils/apiErrors'
import { cambiaronDatos, datosDe, evaluarDatos, modalidadGuardada, type DatosCalculo } from '../utils/calculo'

/** Espera entre el último cambio y el pedido (cuenta para el límite global de solicitudes). */
const ESPERA_MS = 400

/**
 * Precio sugerido del servidor para `request` (null = no pedir nada). Solo devuelve la respuesta que corresponde
 * a los datos actuales: mientras tanto `pending` es true, y las respuestas viejas se descartan.
 */
export function usePricePreview(request: PricePreviewInput | null) {
  const body = request ? JSON.stringify(request) : null
  const [attempt, setAttempt] = useState(0)
  const key = body === null ? null : `${attempt}:${body}`
  const [result, setResult] = useState<{ key: string; data: PricePreview | null; error: string } | null>(null)

  useEffect(() => {
    if (key === null) return
    let stale = false
    const timer = setTimeout(() => {
      previewPrice(JSON.parse(key.slice(key.indexOf(':') + 1)) as PricePreviewInput)
        .then((data) => { if (!stale) setResult({ key, data, error: '' }) })
        .catch((e) => { if (!stale) setResult({ key, data: null, error: errorMessage(e, 'No se pudo calcular el precio sugerido.') }) })
    }, ESPERA_MS)
    return () => { stale = true; clearTimeout(timer) }
  }, [key])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  const current = result && result.key === key ? result : null
  return { data: current?.data ?? null, pending: key !== null && !current, error: current?.error ?? '', retry }
}

/** Datos escritos ya validados, con su precio sugerido y el costo base para la ganancia. */
export function useCalculo(modalidad: Modalidad | null, datos: DatosCalculo, guardado: Producto | null) {
  const evaluacion = evaluarDatos(modalidad, datos, guardado)
  const preview = usePricePreview(evaluacion.request)
  // El costo por kilo no depende del %: se conserva mientras no cambien modalidad, costo, peso ni merma.
  const { errores, costo, peso, merma } = evaluacion
  const claveCosto = modalidad && modalidad !== 'unidad' && !errores.precio_costo && !errores.peso_pieza_kg && !errores.merma_pct
    ? JSON.stringify([modalidad, costo, peso, merma])
    : null
  const [ultimo, setUltimo] = useState<{ clave: string; costoKg: number } | null>(null)
  const costoKg = preview.data?.costo_kg ?? null
  if (claveCosto && costoKg !== null && (ultimo?.clave !== claveCosto || ultimo.costoKg !== costoKg)) setUltimo({ clave: claveCosto, costoKg })

  const costoBase = modalidad === 'unidad'
    ? (errores.precio_costo ? null : costo)
    : costoKg ?? (ultimo && ultimo.clave === claveCosto ? ultimo.costoKg : null)
  return { modalidad, evaluacion, preview, costoBase }
}

export type Calculo = ReturnType<typeof useCalculo>

/**
 * Lo guardado de un producto, para comparar la ganancia de antes; null mientras no cambien el costo, el peso ni la
 * merma (recién ahí, en pesables, consulta su costo por kilo).
 */
export function useGananciaAnterior(producto: Producto | null, calculo: Calculo) {
  const cambio = !!producto && cambiaronDatos(producto, calculo.modalidad, calculo.evaluacion)
  const modalidad = producto ? modalidadGuardada(producto) : null
  const request = producto && cambio && modalidad !== 'unidad' ? evaluarDatos(modalidad, datosDe(producto), null).request : null
  const preview = usePricePreview(request)
  if (!producto || !cambio) return null
  return { producto, costoBase: modalidad === 'unidad' ? producto.precio_costo : preview.data?.costo_kg ?? null }
}
