import { formatPct, type LineaGanancia } from '../utils/calculo'
import { formatMoney } from '../utils/format'

interface Props {
  lineas: LineaGanancia[]
  /** `formulario`: precios escritos; `panel`: el precio de hoy; `avisos`: solo las advertencias (confirmación). */
  modo: 'formulario' | 'panel' | 'avisos'
}

/** Ganancia (o pérdida) de cada precio. Solo informa: nunca bloquea ni cambia un precio. */
export default function Ganancia({ lineas, modo }: Props) {
  const frases = lineas.map((l) => {
    const tramo = l.tramo ? `${l.tramo}: ` : ''
    // Después del rótulo del tramo la frase sigue en minúscula.
    const frase = (texto: string) => tramo + (tramo ? texto.charAt(0).toLowerCase() + texto.slice(1) : texto)
    const detalle = `${formatPct(Math.abs(l.pct))} (${formatMoney(Math.abs(l.monto))} ${l.por})`
    const perdida = l.monto < 0
    let texto: string | null = null
    if (perdida) {
      const inicio = modo === 'panel' ? 'Con el precio de hoy, pérdida:'
        : modo === 'avisos' ? 'Pérdida:' : tramo ? 'Perdés' : 'Con tu precio perdés'
      const antes = l.antes === null ? '' : ` Antes ganabas ${formatPct(l.antes)}.`
      texto = `${frase(inicio)} ${detalle}.${modo === 'formulario' ? ' Podés guardar igual.' : ''}${antes}`
    } else if (modo !== 'avisos') {
      const inicio = modo === 'panel' ? 'Con el precio de hoy, ganás' : tramo ? 'Ganás' : 'Con tu precio ganás'
      texto = `${frase(inicio)} ${detalle}`
    }
    const menos = !perdida && l.antes !== null ? `${frase('Ganás menos')}: antes ${formatPct(l.antes)}, ahora ${formatPct(l.pct)}.` : null
    return { clave: l.clave, perdida, texto, menos }
  })
  const textos = frases.map((f) => f.texto && <p key={f.clave} className={f.perdida ? 'error' : undefined}>{f.texto}</p>)
  const avisos = frases.map((f) => f.menos && <p key={`${f.clave}-menos`} className="aviso">{f.menos}</p>)

  return (
    <div className="ganancia" aria-live="polite">
      {/* En el formulario todas las líneas van en una sola caja, que se marca entera si alguna es pérdida. */}
      {modo === 'formulario' && frases.some((f) => f.texto)
        ? <div className={frases.some((f) => f.perdida) ? 'ganancia-caja perdida' : 'ganancia-caja'}>{textos}</div>
        : textos}
      {avisos}
    </div>
  )
}
