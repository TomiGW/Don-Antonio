import { useCallback, useEffect, useState } from 'react'
import { deleteProducts, downloadExport, listProducts, onProductsChanged, reduceStock, type Producto } from '../api/products'
import Modal from '../components/Modal'
import PageHead from '../components/PageHead'
import ProductFormModal from '../components/ProductFormModal'
import { errorMessage } from '../utils/apiErrors'
import { formatDateTime, formatMoney } from '../utils/format'

/** Productos por página. */
const PAGE_SIZE = 24

/** Precio para mostrar: por unidad; por 100 g y 250 g en los pesables con tramos (Fiambres); por kilo en los demás pesables. */
const priceLabel = (p: Producto) =>
  p.precio_100g !== null
    ? `${formatMoney(p.precio_100g)} / 100 gr · ${formatMoney(p.precio_250g ?? 0)} / 250 gr`
    : p.tipo === 'pesable' ? `${formatMoney(p.precio ?? 0)} / kg` : formatMoney(p.precio ?? 0)

/**
 * Catálogo de productos: grilla paginada con búsqueda por nombre/código, edición, y eliminación
 * (individual o de varios seleccionados, con confirmación).
 */
export default function Productos() {
  const [items, setItems] = useState<Producto[]>([])
  const [total, setTotal] = useState(0)
  const [busqueda, setBusqueda] = useState('')
  const [q, setQ] = useState('')
  const [pagina, setPagina] = useState(0)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [editando, setEditando] = useState<Producto | null>(null)
  const [seleccionando, setSeleccionando] = useState(false)
  const [marcados, setMarcados] = useState<Set<string>>(new Set())
  const [confirmar, setConfirmar] = useState<string[] | null>(null)
  const [borrando, setBorrando] = useState(false)
  const [exportando, setExportando] = useState(false)
  // Fiambre al que se le va a reducir una pieza entera (pide confirmación).
  const [reduciendo, setReduciendo] = useState<Producto | null>(null)
  const [procesandoReduccion, setProcesandoReduccion] = useState(false)

  // Espera 300 ms tras la última tecla para buscar, y vuelve a la primera página.
  useEffect(() => {
    const t = setTimeout(() => { setQ(busqueda.trim()); setPagina(0) }, 300)
    return () => clearTimeout(t)
  }, [busqueda])

  const cargar = useCallback(async () => {
    try {
      const r = await listProducts({ q, limit: PAGE_SIZE, offset: pagina * PAGE_SIZE })
      // Si la pagina quedo vacia (se borraron los ultimos), se retrocede una.
      if (r.items.length === 0 && pagina > 0) { setPagina((p) => p - 1); return }
      setItems(r.items); setTotal(r.total); setError('')
    } catch (e) {
      setError(errorMessage(e, 'No se pudieron cargar los productos.'))
    } finally { setCargando(false) }
  }, [q, pagina])

  // eslint-disable-next-line react-hooks/set-state-in-effect -- sincroniza el listado con la API
  useEffect(() => { void cargar() }, [cargar])
  useEffect(() => onProductsChanged(() => void cargar()), [cargar])

  function marcar(codigo: string) {
    setMarcados((prev) => {
      const n = new Set(prev)
      if (n.has(codigo)) n.delete(codigo); else n.add(codigo)
      return n
    })
  }

  function terminarSeleccion() { setSeleccionando(false); setMarcados(new Set()) }

  async function eliminar() {
    if (!confirmar) return
    setBorrando(true)
    try {
      const r = await deleteProducts(confirmar)
      setAviso(
        `${r.deleted.length} ${r.deleted.length === 1 ? 'producto eliminado' : 'productos eliminados'}.` +
        (r.warnings.length ? ` Advertencia: ${r.warnings.map((w) => w.message).join(' ')}` : ''),
      )
      setConfirmar(null)
      terminarSeleccion()
      await cargar()
    } catch (e) {
      setError(errorMessage(e, 'No se pudo eliminar.'))
      setConfirmar(null)
    } finally { setBorrando(false) }
  }

  /** Descarga todos los productos activos en un Excel con el formato de la carga masiva. */
  async function exportar() {
    setExportando(true)
    try {
      await downloadExport()
      setError('')
    } catch (e) {
      setError(errorMessage(e, 'No se pudo exportar los productos.'))
    } finally { setExportando(false) }
  }

  /** Se vendió una pieza entera del fiambre: baja 1 del stock y queda registrado. */
  async function reducir() {
    if (!reduciendo) return
    setProcesandoReduccion(true)
    try {
      const r = await reduceStock(reduciendo.codigo)
      setAviso(`Stock de ${reduciendo.nombre} reducido: quedan ${r.stock}.`)
      setReduciendo(null)
      await cargar()
    } catch (e) {
      setError(errorMessage(e, 'No se pudo reducir el stock.'))
      setReduciendo(null)
    } finally { setProcesandoReduccion(false) }
  }

  const paginas = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <>
      <PageHead titulo="Productos" subtitulo="Catálogo, categorías y productos destacados" />

      <div className="barra-productos">
        <input
          className="search" type="search" placeholder="Filtrar por nombre o código"
          value={busqueda} onChange={(e) => setBusqueda(e.target.value)}
        />
        {seleccionando ? (
          <>
            <button className="btn secundario" onClick={terminarSeleccion}>Cancelar</button>
            <button className="btn peligro" disabled={marcados.size === 0} onClick={() => setConfirmar([...marcados])}>
              Eliminar seleccionados ({marcados.size})
            </button>
          </>
        ) : (
          <button className="btn secundario" onClick={() => setSeleccionando(true)} disabled={items.length === 0}>
            Seleccionar varios
          </button>
        )}
        <button className="btn secundario" onClick={() => void exportar()} disabled={exportando}>
          {exportando ? 'Exportando…' : 'Exportar a Excel'}
        </button>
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
        <div className="grilla">
          {items.map((p) => (
            <article key={p.codigo} className={`card producto${marcados.has(p.codigo) ? ' marcado' : ''}`}>
              <header>
                {seleccionando && (
                  <input
                    type="checkbox" checked={marcados.has(p.codigo)} onChange={() => marcar(p.codigo)}
                    aria-label={`Seleccionar ${p.nombre}`}
                  />
                )}
                <div>
                  <h3>{p.nombre}</h3>
                  <span className="apagado">{p.marca} · {p.codigo}</span>
                </div>
                {p.es_oferta && <span className="etiqueta oferta">Oferta</span>}
              </header>
              {p.descripcion && <p className="descripcion">{p.descripcion}</p>}
              <div className="precio">{priceLabel(p)}</div>
              <dl>
                <div><dt>Stock</dt><dd>{p.stock}</dd></div>
                <div><dt>Categoría</dt><dd>{p.categoria ?? 'Sin categoría'}</dd></div>
                <div><dt>Tipo</dt><dd>{p.tipo === 'pesable' ? 'Pesable' : 'Unitario'}</dd></div>
                <div><dt>Último ingreso</dt><dd>{p.ultimo_ingreso ? formatDateTime(p.ultimo_ingreso) : '—'}</dd></div>
              </dl>
              {!seleccionando && (
                <footer>
                  {p.tipo === 'pesable' && (
                    <button className="btn secundario" disabled={p.stock <= 0} onClick={() => setReduciendo(p)}>Reducir stock</button>
                  )}
                  <button className="btn secundario" onClick={() => setEditando(p)}>Editar</button>
                  <button className="btn secundario peligro-txt" onClick={() => setConfirmar([p.codigo])}>Eliminar</button>
                </footer>
              )}
            </article>
          ))}
        </div>
      ) : !error && (
        <div className="card">
          {q ? 'No hay productos que coincidan con la búsqueda.' : 'Todavía no hay productos. Usá el botón + para añadir el primero.'}
        </div>
      )}

      {total > PAGE_SIZE && (
        <div className="paginacion">
          <button className="btn secundario" disabled={pagina === 0} onClick={() => setPagina((p) => p - 1)}>Anterior</button>
          <span>Página {pagina + 1} de {paginas} · {total} productos</span>
          <button className="btn secundario" disabled={pagina + 1 >= paginas} onClick={() => setPagina((p) => p + 1)}>Siguiente</button>
        </div>
      )}

      {editando && <ProductFormModal producto={editando} onClose={() => setEditando(null)} />}

      {reduciendo && (
        <Modal titulo="Reducir stock" onClose={() => setReduciendo(null)} ancho={440}>
          <div className="form">
            <p>
              ¿Se vendió una pieza entera de <strong>{reduciendo.nombre}</strong>? Se bajará 1 del stock
              ({reduciendo.stock} → {reduciendo.stock - 1}) y quedará registrado.
            </p>
            <div className="acciones">
              <button className="btn secundario" onClick={() => setReduciendo(null)}>Cancelar</button>
              <button className="btn" disabled={procesandoReduccion} onClick={reducir}>{procesandoReduccion ? 'Guardando…' : 'Reducir stock'}</button>
            </div>
          </div>
        </Modal>
      )}

      {confirmar && (
        <Modal titulo="Eliminar productos" onClose={() => setConfirmar(null)} ancho={440}>
          <div className="form">
            <p>
              {confirmar.length === 1
                ? `¿Eliminar el producto ${confirmar[0]}?`
                : `¿Eliminar ${confirmar.length} productos?`}{' '}
              Dejarán de aparecer en el sistema.
            </p>
            <div className="acciones">
              <button className="btn secundario" onClick={() => setConfirmar(null)}>Cancelar</button>
              <button className="btn peligro" disabled={borrando} onClick={eliminar}>{borrando ? 'Eliminando…' : 'Eliminar'}</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
