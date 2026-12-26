import type { ReactNode } from 'react'
import type { Calculo } from '../hooks/usePricePreview'
import { CADA_100_G, numeroATexto, PRECIOS_DE, preciosSugeridos } from '../utils/calculo'
import { formatMoney } from '../utils/format'

interface Props {
  calculo: Calculo
  /** Los precios sugeridos ya son los que hay: no queda nada para usar. */
  yaUsado: boolean
  /** Impide usar el calculado aunque esté completo (p. ej. todavía no se ven los campos de precio). */
  bloqueado?: boolean
  onUsar: () => void
  ayuda?: ReactNode
}

const ROTULOS = { unidad: { precio: 'por unidad' }, kilo: { precio: 'por kilo' }, tramos: { precio_100g: 'Menos de 250 g', precio_250g: '250 g o más' } }

/** Precio sugerido (calculado por el servidor) y el botón "Usar el calculado". */
export default function PrecioSugerido({ calculo, yaUsado, bloqueado = false, onUsar, ayuda }: Props) {
  const { modalidad, evaluacion, preview } = calculo
  const { data, pending, error, retry } = preview
  const sugeridos = preciosSugeridos(modalidad, data)
  const completo = !!modalidad && sugeridos.length === PRECIOS_DE[modalidad].length
  const unSoloMargen = modalidad === 'tramos' && !evaluacion.falta && data !== null
    && data.faltan.some((f) => f.startsWith('margen_menor') || f.startsWith('margen_desde'))
  const pesable = modalidad === 'kilo' || modalidad === 'tramos'

  return (
    <div className="sugerido">
      <div className="sugerido-importes" aria-live="polite">
        {pesable && calculo.costoBase !== null && evaluacion.peso !== null && (
          <p>
            De la pieza vendés {numeroATexto(evaluacion.peso * (1 - evaluacion.merma / 100), 3)} kg:
            cada kilo te cuesta {formatMoney(calculo.costoBase)}.
          </p>
        )}
        {evaluacion.usaCostoGuardado && <p className="apagado">Se usa el costo guardado: {formatMoney(evaluacion.costo!)}.</p>}
        {evaluacion.falta ? <p className="apagado">{evaluacion.falta}</p> : pending && <p className="apagado">Calculando…</p>}
        {!evaluacion.falta && sugeridos.map(({ clave, valor }) => (modalidad === 'tramos' ? (
          <div key={clave}>
            <p>{ROTULOS.tramos[clave as 'precio_100g' | 'precio_250g']}: <strong>{formatMoney(valor)}</strong> {CADA_100_G}</p>
            <p className="ayuda">Equivale a {formatMoney(valor * 10)} el kilo (referencia, no es lo que se cobra)</p>
          </div>
        ) : (
          <p key={clave}><strong>{formatMoney(valor)}</strong> {ROTULOS[modalidad!].precio}</p>
        )))}
        {unSoloMargen && <p className="apagado">Falta un % de ganancia para sugerir los dos precios de 100 g.</p>}
        {!evaluacion.falta && !!data?.fuera_de_rango.length && <p className="error">El precio calculado supera el máximo permitido.</p>}
      </div>
      {error && (
        <>
          <p className="error" role="alert">{error}</p>
          <button type="button" className="btn secundario" onClick={retry}>Reintentar</button>
        </>
      )}
      {ayuda && <p className="ayuda">{ayuda}</p>}
      <button type="button" className="btn secundario" disabled={bloqueado || !completo || !!evaluacion.falta || yaUsado} onClick={onUsar}>
        {completo && yaUsado ? 'Ya estás usando el calculado' : 'Usar el calculado'}
      </button>
    </div>
  )
}
