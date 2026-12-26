import { useCallback, useEffect, useRef, useState } from 'react'
import { cantidadLabel, deleteSale, FORMAS_DE_PAGO, listSales, onSalesChanged, notifySalesChanged, type Venta } from '../api/sales'
import { notifyProductsChanged } from '../api/products'
import FacturaModal from '../components/FacturaModal'
import { IconoImpresora, IconoTacho } from '../components/Iconos'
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

const unidadesLabel = (n: number) => (n === 1 ? '1 unidad' : `${n} unidades`)

/**
 * Historial de ventas (una fila por venta) y alta manual de ventas. Una venta no se edita; para borrarla
 * hay que reconfirmar y, si tiene productos unitarios, elegir si esas unidades vuelven al stock.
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
  const [factura, setFactura] = useState<{ venta: Venta; recienRegistrada: boolean } | null>(null)
  const botonNueva = useRef<HTMLButtonElement>(null)
  const enfocarNueva = useRef(false)
  // Borrado en curso: qué botón se apretó.
  const [borrando, setBorrando] = useState<'devolver' | 'sin-devolver' | null>(null)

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

  // Al cerrar la factura el Modal devuelve el foco a la fila; si ese botón ya no está (o venía del alta), va a "Nueva venta".
  useEffect(() => {
    if (factura || !enfocarNueva.current) return
    enfocarNueva.current = false
    botonNueva.current?.focus()
  }, [factura])

  function cerrarFactura() {
    enfocarNueva.current = !!factura?.recienRegistrada || !items.some((v) => v.id === factura?.venta.id)
    setFactura(null)
  }

  async function eliminar(devolver: boolean) {
    if (!confirmar) return
    const unidades = unidadesADevolver(confirmar)
    setBorrando(devolver ? 'devolver' : 'sin-devolver')
    try {
      const r = await deleteSale(confirmar.id, devolver)
      const detalle = r.unidades_devueltas
        ? ` Se devolvieron al stock: ${unidadesLabel(r.unidades_devueltas)}.`
        : !devolver && unidades ? ' No se devolvieron unidades al stock.' : ''
      setAviso(`Venta ${r.id} eliminada.${detalle}`)
      setConfirmar(null)
      notifyProductsChanged()
      notifySalesChanged()
    } catch (e) {
      setError(errorMessage(e, 'No se pudo eliminar la venta.'))
      setConfirmar(null)
    } finally { setBorrando(null) }
  }

  const aDevolver = confirmar ? unidadesADevolver(confirmar) : 0
  const paginas = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <>
      <PageHead titulo="Ventas" subtitulo="Historial de ventas registradas" />

      <div className="barra-productos">
        <span className="apagado">{total} {total === 1 ? 'venta' : 'ventas'}</span>
        <span className="topbar-spacer" />
        <button ref={botonNueva} className="btn" onClick={() => { setAviso(''); setNueva(true) }}>Nueva venta</button>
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
                  <td>
                    <div className="acciones-venta">
                      <button type="button" className="btn secundario btn-icono" aria-label={`Imprimir factura de ${v.id}`} title="Imprimir factura" onClick={() => setFactura({ venta: v, recienRegistrada: false })}>
                        <IconoImpresora />
                      </button>
                      <button type="button" className="btn secundario btn-icono peligro-txt" aria-label="Eliminar" title="Eliminar" onClick={() => setConfirmar(v)}>
                        <IconoTacho />
                      </button>
                    </div>
                  </td>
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

      {nueva && <SaleFormModal onClose={() => setNueva(false)} onRegistrada={(venta) => setFactura({ venta, recienRegistrada: true })} />}

      {factura && <FacturaModal venta={factura.venta} recienRegistrada={factura.recienRegistrada} onClose={cerrarFactura} />}

      {confirmar && (
        <Modal titulo="Eliminar venta" onClose={() => setConfirmar(null)} ancho={aDevolver > 0 ? 600 : 460}>
          <div className="form">
            <p>
              ¿Seguro que querés eliminar la venta <strong>{confirmar.id}</strong> por {formatMoney(confirmar.total)}?
              {aDevolver > 0 && <> Tiene {unidadesLabel(aDevolver)} de productos por unidad: elegí si vuelven al stock.</>}{' '}
              Esta acción no se puede deshacer.
            </p>
            <div className="acciones">
              <button className="btn secundario" onClick={() => setConfirmar(null)}>Cancelar</button>
              {aDevolver > 0 && (
                <button className="btn secundario peligro-txt" disabled={!!borrando} onClick={() => void eliminar(false)}>
                  {borrando === 'sin-devolver' ? 'Eliminando…' : 'Eliminar sin devolver'}
                </button>
              )}
              <button className="btn peligro" disabled={!!borrando} onClick={() => void eliminar(true)}>
                {borrando === 'devolver' ? 'Eliminando…' : aDevolver > 0 ? 'Eliminar y devolver al stock' : 'Sí, eliminar venta'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
