import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { notifySalesChanged, previewReceipt, printReceipt, type Venta } from '../api/sales'
import { errorMessage } from '../utils/apiErrors'
import { formatMoney } from '../utils/format'
import Modal from './Modal'
import './factura.css'

interface Props {
  venta: Venta
  /** true: se abre justo después de registrar la venta; false: reimpresión desde el historial. */
  recienRegistrada: boolean
  onClose: () => void
}

type Estado = 'listo' | 'imprimiendo' | 'impresa' | 'fallo' | 'inexistente'

/**
 * Pop up del comprobante interno de venta: muestra la vista previa (calculada por el backend) y lo imprime
 * en la impresora térmica. Avisa que hay que poner el rollo de factura antes de imprimir.
 */
export default function FacturaModal({ venta, recienRegistrada, onClose }: Props) {
  const [svg, setSvg] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  const [errorVista, setErrorVista] = useState('')
  const [estado, setEstado] = useState<Estado>('listo')
  const [error, setError] = useState('')
  const enviando = useRef(false)
  const secundario = useRef<HTMLButtonElement>(null)
  const principal = useRef<HTMLButtonElement>(null)

  const noExiste = `La venta ${venta.id} ya no existe. Actualizá el historial.`

  function ventaInexistente() {
    setEstado('inexistente'); setError(noExiste)
    notifySalesChanged()
  }

  useEffect(() => {
    let vigente = true
    previewReceipt(venta.id)
      .then((r) => { if (vigente) setSvg(r.svg) })
      .catch((e) => {
        if (!vigente) return
        if (e instanceof ApiError && e.status === 404) ventaInexistente()
        else setErrorVista('No se pudo cargar la vista previa. Igual podés imprimir la factura.')
      })
      .finally(() => { if (vigente) setCargando(false) })
    return () => { vigente = false }
  }, [venta.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Al terminar un envío, los botones cambian: el foco vuelve adentro, sobre el que no reimprime.
  useEffect(() => {
    if (estado === 'impresa') principal.current?.focus()
    else if (estado === 'fallo' || estado === 'inexistente') secundario.current?.focus()
  }, [estado])

  async function imprimir() {
    if (enviando.current) return
    enviando.current = true
    setEstado('imprimiendo'); setError('')
    try {
      await printReceipt(venta.id)
      setEstado('impresa')
    } catch (e) {
      const status = e instanceof ApiError ? e.status : null
      if (status === 404) { ventaInexistente(); return }
      // Con un 4xx el pedido fue rechazado; con error de red (0) o 5xx no se sabe si el papel llegó a salir.
      const rechazado = status !== null && status >= 400 && status < 500
      const revisar = ' Antes de reintentar, fijate que no haya salido.' + (recienRegistrada ? ' La venta quedó registrada.' : '')
      if (status === 429) setError('Se mandaron muchas impresiones seguidas. Esperá un minuto y probá de nuevo.')
      else if (status === 502) setError('No se pudo imprimir la factura. Revisá que la impresora esté encendida, conectada y con papel.' + revisar)
      else setError(errorMessage(e, 'No se pudo imprimir la factura.') + (rechazado ? '' : revisar))
      setEstado('fallo')
    } finally { enviando.current = false }
  }

  const imprimiendo = estado === 'imprimiendo'
  const impresa = estado === 'impresa'
  const cerrarTexto = recienRegistrada ? 'Ahora no' : estado === 'fallo' ? 'Cerrar' : 'Cancelar'
  // La imagen vive solo en memoria (data URI dentro de un <img>: no ejecuta scripts ni se guarda).
  const imagen = svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : null

  return (
    <Modal titulo={recienRegistrada ? 'Venta registrada' : `Factura ${venta.id}`} onClose={onClose} ancho={460} bloqueado={imprimiendo}>
      <div className="form">
        {recienRegistrada && (
          <p>
            <strong>{venta.id}</strong> · Total <strong>{formatMoney(venta.total)}</strong>
            {venta.vuelto !== null && <> · Vuelto <strong>{formatMoney(venta.vuelto)}</strong></>}
          </p>
        )}

        {estado !== 'inexistente' && (
          <div className="etiqueta-preview factura-preview">
            {imagen ? (
              <>
                <img src={imagen} alt={`Vista previa de la factura ${venta.id}`} />
                <small className="apagado">Vista previa aproximada: la impresora usa sus propias fuentes.</small>
              </>
            ) : cargando ? <p className="apagado">Cargando vista previa…</p>
              : <div className="error" role="alert">{errorVista}</div>}
          </div>
        )}

        <div className="modal-pie">
          {(estado === 'listo' || estado === 'imprimiendo' || estado === 'fallo') && (
            <div className="aviso">Antes de imprimir: colocá el rollo de factura en la impresora. Las etiquetas usan otro rollo.</div>
          )}
          {error && <div className="error" role="alert">{error}</div>}
          {impresa && <div className="exito" role="status">Factura enviada a la impresora. Para imprimir etiquetas, volvé a colocar el rollo de etiquetas.</div>}

          <div className="acciones">
            {estado === 'inexistente' ? (
              <button key="cerrar" ref={secundario} type="button" className="btn secundario" onClick={onClose}>Cerrar</button>
            ) : impresa ? (
              <>
                <button key="otra" type="button" className="btn secundario" onClick={() => void imprimir()}>Imprimir otra copia</button>
                <button key="listo" ref={principal} type="button" className="btn" onClick={onClose}>Listo</button>
              </>
            ) : (
              <>
                <button key="no" ref={secundario} type="button" className="btn secundario" onClick={onClose} disabled={imprimiendo}>{cerrarTexto}</button>
                <button key="imprimir" type="button" className="btn" onClick={() => void imprimir()} disabled={imprimiendo || cargando}>
                  {imprimiendo ? 'Imprimiendo…' : estado === 'fallo' ? 'Reintentar' : 'Imprimir factura'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
