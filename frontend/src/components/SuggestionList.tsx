import { useEffect, useRef, useState } from 'react'
import type { Producto } from '../api/products'

interface Props {
  items: Producto[]
  onPick: (p: Producto) => void
  /** Texto pequeño a la derecha del nombre (código, stock, tipo...). */
  detail: (p: Producto) => string
}

/**
 * Lista desplegable de productos sugeridos por el autocompletado. No se muestra si está vacía.
 * Debe ir dentro del mismo contenedor que el input. Se cierra con Escape (sin cerrar el modal),
 * al salir del campo o al hacer clic afuera; se reabre al escribir, al enfocar o al llegar resultados nuevos.
 */
export default function SuggestionList({ items, onPick, detail }: Props) {
  const ref = useRef<HTMLUListElement>(null)
  const [dismissed, setDismissed] = useState(false)
  const hasItems = items.length > 0

  // Resultados nuevos: reabrir solo si el foco sigue dentro del campo (si ya salió, no tapar el campo siguiente).
  useEffect(() => {
    const host = ref.current?.parentElement
    setDismissed(!host || !host.contains(document.activeElement))
  }, [items])

  useEffect(() => {
    const host = ref.current?.parentElement
    if (!host || !hasItems) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && ref.current && !ref.current.hidden) {
        e.stopPropagation() // no cierra el modal contenedor
        setDismissed(true)
      }
    }
    const onFocusOut = (e: FocusEvent) => {
      if (!host.contains(e.relatedTarget as Node | null)) setDismissed(true)
    }
    const reopen = () => setDismissed(false)
    const onDocMouseDown = (e: MouseEvent) => {
      if (!host.contains(e.target as Node)) setDismissed(true)
    }
    host.addEventListener('keydown', onKeyDown)
    host.addEventListener('focusout', onFocusOut)
    host.addEventListener('focusin', reopen)
    host.addEventListener('input', reopen)
    document.addEventListener('mousedown', onDocMouseDown)
    return () => {
      host.removeEventListener('keydown', onKeyDown)
      host.removeEventListener('focusout', onFocusOut)
      host.removeEventListener('focusin', reopen)
      host.removeEventListener('input', reopen)
      document.removeEventListener('mousedown', onDocMouseDown)
    }
  }, [hasItems])

  if (!hasItems) return null
  return (
    <ul ref={ref} className="sugerencias" role="listbox" hidden={dismissed} onMouseDown={(e) => e.preventDefault()}>
      {items.map((p) => (
        <li key={p.codigo}>
          <button type="button" onClick={() => onPick(p)}>
            {p.nombre} · {p.marca} <small>{detail(p)}</small>
          </button>
        </li>
      ))}
    </ul>
  )
}
