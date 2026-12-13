import { useCallback, useEffect, useState } from 'react'
import { cantidadLabel, downloadSalesExport, getSalesStats, onSalesChanged, type Stats } from '../api/sales'
import PageHead from '../components/PageHead'
import { errorMessage } from '../utils/apiErrors'
import { formatMoney } from '../utils/format'

/** "2026-12-13" → "13/12" */
const shortDay = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

/** Barras diarias de los últimos 30 días (SVG simple, sin librerías). Cada barra explica su día con un tooltip. */
function DailyChart({ serie }: { serie: Stats['serie'] }) {
  const W = 720, H = 180, PAD = 4
  const max = Math.max(...serie.map((d) => d.total), 1)
  const slot = (W - PAD * 2) / serie.length
  return (
    <svg viewBox={`0 0 ${W} ${H + 18}`} className="grafico" role="img" aria-label="Ventas por día de los últimos 30 días">
      {serie.map((d, i) => {
        const h = Math.max((d.total / max) * H, d.total > 0 ? 2 : 0)
        return (
          <g key={d.fecha}>
            <rect x={PAD + i * slot + 2} y={H - h} width={slot - 4} height={h} rx={2} className="barra">
              <title>{`${shortDay(d.fecha)}: ${formatMoney(d.total)} (${d.ventas} ${d.ventas === 1 ? 'venta' : 'ventas'})`}</title>
            </rect>
            {i % 5 === 0 && <text x={PAD + i * slot + slot / 2} y={H + 14} textAnchor="middle" className="eje">{shortDay(d.fecha)}</text>}
          </g>
        )
      })}
    </svg>
  )
}

/** Panel principal: ventas de los últimos 30 días, más vendidos y exportación del historial completo a Excel. */
export default function Dashboard() {
  const [stats, setStats] = useState<Stats | null>(null)
  const [error, setError] = useState('')
  const [exportando, setExportando] = useState(false)

  const cargar = useCallback(async () => {
    try { setStats(await getSalesStats()); setError('') }
    catch (e) { setError(errorMessage(e, 'No se pudieron cargar las métricas.')) }
  }, [])

  // eslint-disable-next-line react-hooks/set-state-in-effect -- sincroniza las métricas con la API
  useEffect(() => { void cargar() }, [cargar])
  useEffect(() => onSalesChanged(() => void cargar()), [cargar])

  async function exportar() {
    setExportando(true)
    try { await downloadSalesExport() }
    catch (e) { setError(errorMessage(e, 'No se pudo exportar el historial.')) }
    finally { setExportando(false) }
  }

  const topMax = Math.max(...(stats?.mas_vendidos.map((p) => p.facturacion) ?? [0]), 1)

  return (
    <>
      <PageHead titulo="Panel principal" subtitulo="Ventas de los últimos 30 días y productos más vendidos" />

      <div className="barra-productos">
        <span className="topbar-spacer" />
        <button className="btn secundario" disabled={exportando} onClick={exportar}>
          {exportando ? 'Exportando…' : 'Exportar historial completo (Excel)'}
        </button>
      </div>

      {error && <div className="error" role="alert">{error}</div>}
      {!stats ? (
        !error && <div className="card">Cargando…</div>
      ) : (
        <>
          <div className="metricas">
            <div className="card destacada"><span>Vendido en 30 días</span><strong>{formatMoney(stats.total)}</strong></div>
            <div className="card"><span>Ventas realizadas</span><strong>{stats.ventas}</strong></div>
            <div className="card"><span>Ticket promedio</span><strong>{formatMoney(stats.ticket_promedio)}</strong></div>
          </div>

          <div className="card">
            <h2>Ventas por día</h2>
            {stats.ventas === 0 ? <p className="apagado">No hay ventas en los últimos 30 días.</p> : <DailyChart serie={stats.serie} />}
          </div>

          <div className="card">
            <h2>Más vendidos (últimos 30 días)</h2>
            {stats.mas_vendidos.length === 0 ? (
              <p className="apagado">Todavía no hay productos vendidos en este período.</p>
            ) : (
              <ol className="ranking">
                {stats.mas_vendidos.map((p) => (
                  <li key={p.codigo}>
                    <div className="ranking-fila">
                      <span><strong>{p.nombre}</strong> <span className="apagado">· {cantidadLabel(p.tipo, p.cantidad)}</span></span>
                      <span>{formatMoney(p.facturacion)}</span>
                    </div>
                    <div className="progreso"><div style={{ width: `${(p.facturacion / topMax) * 100}%` }} /></div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </>
      )}
    </>
  )
}
