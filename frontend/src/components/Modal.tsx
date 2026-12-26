import { useEffect, useRef, useState, type ReactNode } from 'react'

/** Props del pop up. `ancho` es el ancho máximo en px. */
interface Props {
  titulo: string
  onClose: () => void
  children: ReactNode
  ancho?: number
  /** Mientras no se puede cerrar (p. ej. guardando): deshabilita la × e ignora Escape y el clic afuera. */
  bloqueado?: boolean
}

/** Pop ups abiertos, del primero al último: el teclado lo atiende solo el de más arriba. */
const abiertos: HTMLElement[] = []

/** Controles a los que se llega con Tab dentro del pop up. */
const tabbables = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]')]
    .filter((el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[hidden]'))

/** Mantiene el ciclo de Tab / Shift+Tab dentro del pop up. */
function trapTab(e: KeyboardEvent, dialog: HTMLElement) {
  const items = tabbables(dialog)
  const current = document.activeElement
  const outside = !dialog.contains(current)
  const atEdge = e.shiftKey ? current === items[0] || current === dialog : current === items[items.length - 1]
  if (!outside && !atEdge) return
  e.preventDefault()
  items[e.shiftKey ? items.length - 1 : 0]?.focus()
}

/**
 * Pop up centrado: se cierra con Escape, con la × o haciendo clic fuera. Retiene el foco mientras está abierto
 * y al cerrarse lo devuelve a quien lo abrió.
 */
export default function Modal({ titulo, onClose, children, ancho = 560, bloqueado = false }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null)
  // Se lee al renderizar: después, un `autoFocus` del contenido ya habría movido el foco.
  const [opener] = useState(() => document.activeElement)

  useEffect(() => {
    const dialog = dialogRef.current!
    // El contenedor y no un botón: así un Enter o espacio no dispara ninguna acción sin querer.
    if (!dialog.contains(document.activeElement)) dialog.focus()
    return () => {
      // Con `isConnected` se ignora el desmontaje simulado de StrictMode, que dejaría el foco afuera.
      if (!dialog.isConnected && opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [opener])

  // Aparte del teclado: ese efecto se rearma cuando cambia `onClose` y no debe alterar el orden.
  useEffect(() => {
    const dialog = dialogRef.current!
    abiertos.push(dialog)
    return () => { abiertos.splice(abiertos.indexOf(dialog), 1) }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // `defaultPrevented`: la tecla ya la usó otro (p. ej. el pop up que estaba arriba y se acaba de cerrar).
      if (e.defaultPrevented || abiertos[abiertos.length - 1] !== dialogRef.current) return
      if (e.key === 'Escape') { e.preventDefault(); if (!bloqueado) onClose() }
      else if (e.key === 'Tab') trapTab(e, dialogRef.current!)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, bloqueado])

  return (
    <div className="modal-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); if (!bloqueado) onClose() } }}>
      <div ref={dialogRef} tabIndex={-1} className="modal card" role="dialog" aria-modal="true" aria-label={titulo} style={{ maxWidth: ancho }}>
        <div className="modal-head">
          <h2>{titulo}</h2>
          <button className="icon-btn" onClick={onClose} disabled={bloqueado} aria-label="Cerrar">×</button>
        </div>
        {children}
      </div>
    </div>
  )
}
