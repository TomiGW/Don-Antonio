import { useCallback, useEffect, useState } from 'react'
import { cantidadLabel, deleteSale, FORMAS_DE_PAGO, listSales, onSalesChanged, notifySalesChanged, type Venta } from '../api/sales'
import { notifyProductsChanged } from '../api/products'
import Modal from '../components/Modal'
import PageHead from '../components/PageHead'
import SaleFormModal from '../components/SaleFormModal'
import { errorMessage } from '../utils/apiErrors'
import { formatDateTime, formatMoney } from '../utils/format'

/** Ventas por página. */
const PAGE_SIZE = 20

const formaPagoLabel = (v: Venta) => FORMAS_DE_PAGO.find((f) => f.valor === v.forma_pago)?.etiqueta ?? v.forma_pago

/** Unidades de productos unitarios que volverían al stock si se borra la venta. */
const unidadesADevolver = (v: Venta) => v.items.filter((i) => i.tipo === 'unitario').reduce((s, i) => s + i.cantidad, 0)

/**
 * Historial de ventas (una fila por venta) y alta manual de ventas. Una venta no se edita; para borrarla
 * hay que reconfirmar, y al borrarla las unidades de productos unitarios vuelven al stock.
 */
export default function Ventas() {
  const [items, setItems] = useState<Venta[]>([])
  const [total, setTotal] = useState(0)
  const [pagina, setPagina] = useState(0)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [nueva, setNueva] = useState(false)
  const [confirmar, setConfirmar] = useState<Venta | null>(null)
  const [borrando, setBorrando] = useState(false)

  const cargar = useCallback(async () => {
    try {
      const r = await listSales({ limit: PAGE_SIZE, offset: pagina * PAGE_SIZE })
      if (r.items.length === 0 && pagina > 0) { setPagina((p) => p - 1); return }
      setItems(r.items); setTotal(r.total); setError('')
    } catch (e) {
      setError(errorMessage(e, 'No se pudieron cargar las ventas.'))
    } finally { setCargando(false) }
  }, [pagina])

  // eslint-disable-next-line react-hooks/set-state-in-effect -- sincroniza el listado con la API
  useEffect(() => { void cargar() }, [cargar])
  useEffect(() => onSalesChanged(() => void cargar()), [cargar])

  async function eliminar() {
    if (!confirmar) return
    setBorrando(true)
    try {
      const r = await deleteSale(confirmar.id)
      setAviso(`Venta ${r.id} eliminada.` + (r.unidades_devueltas ? ` Se devolvieron ${r.unidades_devueltas} unidades al stock.` : ''))
      setConfirmar(null)
      notifyProductsChanged()
      notifySalesChanged()
    } catch (e) {
      setError(errorMessage(e, 'No se pudo eliminar la venta.'))
      setConfirmar(null)
    } finally { setBorrando(false) }
  }

  const paginas = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <>
      <PageHead titulo="Ventas" subtitulo="Historial de ventas registradas" />

      <div className="barra-productos">
        <span className="apagado">{total} {total === 1 ? 'venta' : 'ventas'}</span>
        <span className="topbar-spacer" />
        <button className="btn" onClick={() => { setAviso(''); setNueva(true) }}>Nueva venta</button>
      </div>

      {aviso && <div className="exito" role="status">{aviso}</div>}
      {error && (
        <div className="error" role="alert">
          {error} {!cargando && <button type="button" className="link" onClick={() => { setCargando(true); void cargar() }}>Reintentar</button>}
        </div>
      )}

      {cargando ? (
        <div className="card">Cargando…</div>
      ) : items.length > 0 ? (
        <div className="card tabla-wrap">
          <table className="tabla-ventas">
            <thead>
              <tr>
                <th>Id</th><th>Fecha</th><th>Productos vendidos</th><th>Precio de cada producto</th>
                <th className="num">Precio final</th><th>Forma de pago</th><th>Pago y devolución</th><th />
              </tr>
            </thead>
            <tbody>
              {items.map((v) => (
                <tr key={v.id}>
                  <td><strong>{v.id}</strong></td>
                  <td>{formatDateTime(v.fecha)}</td>
                  <td>
                    <ul className="lista-venta">
                      {v.items.map((i) => <li key={i.codigo}>{i.nombre} <span className="apagado">× {cantidadLabel(i.tipo, i.cantidad)}</span></li>)}
                    </ul>
                  </td>
                  <td>
                    <ul className="lista-venta">
                      {v.items.map((i) => <li key={i.codigo}>{formatMoney(i.precio_unitario)}</li>)}
                    </ul>
                  </td>
                  <td className="num"><strong>{formatMoney(v.total)}</strong></td>
                  <td>{formaPagoLabel(v)}</td>
                  <td>
                    {v.pago_cliente === null ? <span className="apagado">—</span>
                      : <>Pagó {formatMoney(v.pago_cliente)}<br /><span className="apagado">Vuelto {formatMoney(v.vuelto ?? 0)}</span></>}
                  </td>
                  <td><button className="btn secundario peligro-txt" onClick={() => setConfirmar(v)}>Eliminar</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : !error && (
        <div className="card">Todavía no hay ventas. Usá “Nueva venta” para registrar la primera.</div>
      )}

      {total > PAGE_SIZE && (
        <div className="paginacion">
          <button className="btn secundario" disabled={pagina === 0} onClick={() => setPagina((p) => p - 1)}>Anterior</button>
          <span>Página {pagina + 1} de {paginas}</span>
          <button className="btn secundario" disabled={pagina + 1 >= paginas} onClick={() => setPagina((p) => p + 1)}>Siguiente</button>
        </div>
      )}

      {nueva && <SaleFormModal onClose={() => setNueva(false)} />}

      {confirmar && (
        <Modal titulo="Eliminar venta" onClose={() => setConfirmar(null)} ancho={460}>
          <div className="form">
            <p>
              ¿Seguro que querés eliminar la venta <strong>{confirmar.id}</strong> por {formatMoney(confirmar.total)}?
              {unidadesADevolver(confirmar) > 0 && <> Se devolverán {unidadesADevolver(confirmar)} unidades al stock.</>}{' '}
              Esta acción no se puede deshacer.
            </p>
            <div className="acciones">
              <button className="btn secundario" onClick={() => setConfirmar(null)}>Cancelar</button>
              <button className="btn peligro" disabled={borrando} onClick={eliminar}>{borrando ? 'Eliminando…' : 'Sí, eliminar venta'}</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
