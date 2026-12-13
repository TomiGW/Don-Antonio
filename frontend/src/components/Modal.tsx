import { useEffect, type ReactNode } from 'react'

/** Props del pop up. `ancho` es el ancho máximo en px. */
interface Props { titulo: string; onClose: () => void; children: ReactNode; ancho?: number }

/** Pop up centrado: se cierra con Escape, con la × o haciendo clic fuera. */
export default function Modal({ titulo, onClose, children, ancho = 560 }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="modal-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal card" role="dialog" aria-modal="true" aria-label={titulo} style={{ maxWidth: ancho }}>
        <div className="modal-head">
          <h2>{titulo}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Cerrar">×</button>
        </div>
        {children}
      </div>
    </div>
  )
}
