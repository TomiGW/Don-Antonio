import { useCallback, useEffect, useRef, useState } from 'react'
import { suggestProducts, type Producto } from '../api/products'

const EMPTY: Producto[] = []

/**
 * Autocompletado de productos por nombre (o código), con espera de 250 ms entre teclas.
 * Si llegan respuestas fuera de orden, se descartan las viejas.
 *
 * @param text lo que escribió el usuario
 * @param enabled false = no buscar ni mostrar (p. ej. ya se eligió un producto)
 * @returns `suggestions` a mostrar (vacío si no corresponde), `clear` para ocultarlas al elegir una y el estado de la
 * búsqueda (`searching`, `failed`, `notFound`) con `retry` para repetirla.
 */
export function useProductSuggestions(text: string, enabled: boolean, minLength = 2) {
  const [found, setFound] = useState<Producto[]>([])
  const lastRequest = useRef(0)
  const [attempt, setAttempt] = useState(0)
  // Última búsqueda respondida (bien o mal).
  const [settled, setSettled] = useState({ key: '', failed: false })
  const query = text.trim()
  const active = enabled && query.length >= minLength
  const key = `${attempt}:${query}`

  useEffect(() => {
    if (!active) return
    const requestId = ++lastRequest.current
    const isLatest = () => requestId === lastRequest.current
    const timer = setTimeout(() => {
      suggestProducts(query)
        .then((r) => { if (isLatest()) { setFound(r.items); setSettled({ key, failed: false }) } })
        .catch(() => { if (isLatest()) { setFound([]); setSettled({ key, failed: true }) } })
    }, 250)
    return () => clearTimeout(timer)
  }, [query, active, key])

  const clear = useCallback(() => setFound([]), [])
  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  const searching = active && settled.key !== key
  const failed = active && !searching && settled.failed
  const notFound = active && !searching && !failed && found.length === 0
  return { suggestions: active ? found : EMPTY, clear, searching, failed, notFound, retry }
}
