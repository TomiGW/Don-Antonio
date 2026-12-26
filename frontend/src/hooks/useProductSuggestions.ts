import { useCallback, useEffect, useRef, useState } from 'react'
import { suggestProducts, type Producto } from '../api/products'

const EMPTY: Producto[] = []

/**
 * Autocompletado de productos por nombre (o código), con espera de 250 ms entre teclas.
 * Si llegan respuestas fuera de orden, se descartan las viejas.
 *
 * @param text lo que escribió el usuario
 * @param enabled false = no buscar ni mostrar (p. ej. ya se eligió un producto)
 * @returns `suggestions` a mostrar (vacío si no corresponde) y `clear` para ocultarlas al elegir una.
 */
export function useProductSuggestions(text: string, enabled: boolean, minLength = 2) {
  const [found, setFound] = useState<Producto[]>([])
  const lastRequest = useRef(0)
  const query = text.trim()
  const active = enabled && query.length >= minLength

  useEffect(() => {
    if (!active) return
    const requestId = ++lastRequest.current
    const isLatest = () => requestId === lastRequest.current
    const timer = setTimeout(() => {
      suggestProducts(query)
        .then((r) => { if (isLatest()) setFound(r.items) })
        .catch(() => { if (isLatest()) setFound([]) })
    }, 250)
    return () => clearTimeout(timer)
  }, [query, active])

  const clear = useCallback(() => setFound([]), [])
  return { suggestions: active ? found : EMPTY, clear }
}
