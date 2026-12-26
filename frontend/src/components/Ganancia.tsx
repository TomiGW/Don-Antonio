import { formatPct, type LineaGanancia } from '../utils/calculo'
import { formatMoney } from '../utils/format'

interface Props {
  lineas: LineaGanancia[]
  /** `formulario`: precios escritos; `panel`: el precio de hoy; `avisos`: solo las advertencias (confirmación). */
  modo: 'formulario' | 'panel' | 'avisos'
}

/** Ganancia (o pérdida) de cada precio. Solo informa: nunca bloquea ni cambia un precio. */
export default function Ganancia({ lineas, modo }: Props) {
  return (
    <div className="ganancia" aria-live="polite">
      {lineas.map((l) => {
        const tramo = l.tramo ? `${l.tramo}: ` : ''
        const detalle = `${formatPct(Math.abs(l.pct))} (${formatMoney(Math.abs(l.monto))} ${l.por})`
        const antes = l.antes === null ? '' : ` Antes ganabas ${formatPct(l.antes)}.`
        if (l.monto < 0) {
          const inicio = modo === 'panel' ? 'Con el precio de hoy, pérdida' : 'Pérdida'
          return <p key={l.clave} className="error">{tramo}{inicio}: {detalle}.{modo === 'formulario' && ' Podés guardar igual.'}{antes}</p>
        }
        const inicio = modo === 'panel' ? 'Con el precio de hoy, ganás' : 'Con tu precio ganás'
        return (
          <div key={l.clave} className="ganancia">
            {modo !== 'avisos' && <p>{tramo}{inicio} {detalle}</p>}
            {l.antes !== null && <p className="aviso">{tramo}Ganás menos: antes {formatPct(l.antes)}, ahora {formatPct(l.pct)}.</p>}
          </div>
        )
      })}
    </div>
  )
}
