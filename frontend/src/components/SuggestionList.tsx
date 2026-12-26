import { useEffect, useId, useImperativeHandle, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type Ref } from 'react'
import type { Producto } from '../api/products'

/** Teclado que el campo delega en la lista: devuelve `true` si usó la tecla. */
export interface SuggestionKeys { handleKey: (e: ReactKeyboardEvent) => boolean }

interface Props {
  items: Producto[]
  onPick: (p: Producto) => void
  /** Texto pequeño a la derecha del nombre (código, stock, tipo...). */
  detail: (p: Producto) => string
  /**
   * Opcional: activa la selección por teclado (↑/↓ resaltan, Enter elige) y saca las sugerencias del orden de Tab.
   * El campo tiene que llamar a `handleKey` desde su `onKeyDown`.
   */
  keysRef?: Ref<SuggestionKeys>
  /** Id de la sugerencia resaltada (para `aria-activedescendant` del campo). */
  onActiveChange?: (id: string | undefined) => void
  /** Id de la lista mientras está abierta (para `aria-expanded` y `aria-controls` del campo). Solo con `keysRef`. */
  onListChange?: (id: string | undefined) => void
}

/**
 * Lista desplegable de productos sugeridos por el autocompletado. No se muestra si está vacía.
 * Debe ir dentro del mismo contenedor que el input. Se cierra con Escape (sin cerrar el modal),
 * al salir del campo o al hacer clic afuera; se reabre al escribir, al enfocar o al llegar resultados nuevos.
 */
export default function SuggestionList({ items, onPick, detail, keysRef, onActiveChange, onListChange }: Props) {
  const ref = useRef<HTMLUListElement>(null)
  const [dismissed, setDismissed] = useState(false)
  const hasItems = items.length > 0
  const keyboard = !!keysRef
  const id = useId()
  const [active, setActive] = useState(-1)
  const activeItem = dismissed ? undefined : items[active]
  const activeId = keyboard && activeItem ? `${id}-${activeItem.codigo}` : undefined

  const listId = keyboard && hasItems && !dismissed ? `${id}-list` : undefined

  useEffect(() => { onActiveChange?.(activeId) }, [activeId, onActiveChange])
  useEffect(() => { onListChange?.(listId) }, [listId, onListChange])

  useImperativeHandle(keysRef, () => ({
    handleKey(e) {
      const list = ref.current
      if (!list || list.hidden) return false
      if (e.key === 'Enter') {
        if (!activeItem) return false
        e.preventDefault()
        setActive(-1)
        onPick(activeItem)
        return true
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return false
      e.preventDefault()
      const next = e.key === 'ArrowDown' ? (active + 1) % items.length : (active <= 0 ? items.length : active) - 1
      setActive(next)
      list.children[next]?.scrollIntoView?.({ block: 'nearest' })
      return true
    },
  }))

  // Resultados nuevos: reabrir solo si el foco sigue dentro del campo (si ya salió, no tapar el campo siguiente).
  useEffect(() => {
    const host = ref.current?.parentElement
    setDismissed(!host || !host.contains(document.activeElement))
    setActive(-1)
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
    const reopen = () => { setDismissed(false); setActive(-1) }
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
    <ul
      ref={ref} className="sugerencias" role="listbox" hidden={dismissed} onMouseDown={(e) => e.preventDefault()}
      id={keyboard ? `${id}-list` : undefined} tabIndex={keyboard ? -1 : undefined}
    >
      {items.map((p, i) => (
        <li key={p.codigo} role={keyboard ? 'presentation' : undefined}>
          <button
            type="button" onClick={() => onPick(p)}
            {...(keyboard && { id: `${id}-${p.codigo}`, role: 'option', 'aria-selected': i === active, tabIndex: -1 })}
          >
            {p.nombre} · {p.marca} <small>{detail(p)}</small>
          </button>
        </li>
      ))}
    </ul>
  )
}
