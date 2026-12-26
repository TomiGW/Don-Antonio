import type { ReactNode } from 'react'
import type { Calculo } from '../hooks/usePricePreview'
import { numeroATexto, PRECIOS_DE, preciosSugeridos } from '../utils/calculo'
import { formatMoney } from '../utils/format'

interface Props {
  calculo: Calculo
  /** Los precios sugeridos ya son los que hay: no queda nada para usar. */
  yaUsado: boolean
  /** Impide usar el calculado aunque esté completo (p. ej. todavía no se ven los campos de precio). */
  bloqueado?: boolean
  onUsar: () => void
  ayuda?: ReactNode
  /** Encabezado propio; el panel ya tiene el suyo. */
  conTitulo?: boolean
}

const ROTULOS = { precio_100g: 'menos de 250 g', precio_250g: 'llevando 250 g o más' }

/** Precio sugerido (calculado por el servidor) y el botón "Usar el calculado". */
export default function PrecioSugerido({ calculo, yaUsado, bloqueado = false, onUsar, ayuda, conTitulo = false }: Props) {
  const { modalidad, evaluacion, preview } = calculo
  const { data, pending, error, retry } = preview
  const sugeridos = preciosSugeridos(modalidad, data)
  const completo = !!modalidad && sugeridos.length === PRECIOS_DE[modalidad].length
  const unSoloMargen = modalidad === 'tramos' && !evaluacion.falta && data !== null
    && data.faltan.some((f) => f.startsWith('margen_menor') || f.startsWith('margen_desde'))
  const pesable = modalidad === 'kilo' || modalidad === 'tramos'

  return (
    <div className="sugerido">
      {conTitulo && <h4>Precio sugerido</h4>}
      <div className="sugerido-importes" aria-live="polite">
        {pesable && calculo.costoBase !== null && evaluacion.peso !== null && (
          <p className="detalle">
            De la pieza vendés {numeroATexto(evaluacion.peso * (1 - evaluacion.merma / 100), 3)} kg:
            cada kilo te cuesta {formatMoney(calculo.costoBase)}.
          </p>
        )}
        {evaluacion.usaCostoGuardado && <p className="detalle">Se usa el costo guardado: {formatMoney(evaluacion.costo!)}.</p>}
        {evaluacion.falta ? <p className="sugerido-vacio">{evaluacion.falta}</p> : pending && <p className="sugerido-vacio">Calculando…</p>}
        {!evaluacion.falta && sugeridos.length > 0 && (
          <dl>
            {sugeridos.map(({ clave, valor }) => (
              <div key={clave}>
                {clave === 'precio'
                  ? <dt>{modalidad === 'unidad' ? 'Cada unidad' : 'El kilo'}</dt>
                  : <dt>Cada 100 g<small>{ROTULOS[clave]}</small></dt>}
                <dd>
                  {formatMoney(valor)}
                  {clave !== 'precio' && <small>El kilo: {formatMoney(valor * 10)}</small>}
                </dd>
              </div>
            ))}
          </dl>
        )}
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
