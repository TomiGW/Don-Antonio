import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import {
  adjustStock, editProduct, loadProduct, notifyProductsChanged, suggestProducts,
  type Producto, type ProductoInput, type Tipo,
} from '../api/products'
import Modal from './Modal'

interface Props {
  /** Si viene, el formulario edita ese producto; si no, es una carga nueva. */
  producto?: Producto
  onClose: () => void
}

const VACIO: ProductoInput = {
  nombre: '', marca: '', tipo: 'unitario', precio: '', precio_100g: '', precio_250g: '',
  precio_costo: '', cantidad: '', distribuidor: '', es_oferta: false,
}

const num = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n))

function desdeProducto(p: Producto): ProductoInput {
  return {
    nombre: p.nombre, marca: p.marca, tipo: p.tipo, precio: num(p.precio), precio_100g: num(p.precio_100g),
    precio_250g: num(p.precio_250g), precio_costo: num(p.precio_costo), cantidad: '', distribuidor: '', es_oferta: p.es_oferta,
  }
}

export default function ProductFormModal({ producto, onClose }: Props) {
  const edicion = !!producto
  const [f, setF] = useState<ProductoInput>(producto ? desdeProducto(producto) : VACIO)
  const [stockPesable, setStockPesable] = useState(producto ? String(producto.stock) : '')
  const [errores, setErrores] = useState<Record<string, string>>({})
  const [errorGeneral, setErrorGeneral] = useState('')
  const [exito, setExito] = useState('')
  const [enviando, setEnviando] = useState(false)
  // Producto existente elegido del autocompletado: la carga suma stock a ese codigo.
  const [existente, setExistente] = useState<Producto | null>(null)
  const [sugerencias, setSugerencias] = useState<Producto[]>([])
  const seq = useRef(0)

  function set<K extends keyof ProductoInput>(k: K, v: ProductoInput[K]) {
    setF((prev) => ({ ...prev, [k]: v }))
    setErrores((prev) => { if (!prev[k]) return prev; const { [k]: _, ...rest } = prev; return rest })
    setExito('')
  }

  // Autocompletado por nombre (solo en carga nueva y mientras no se haya elegido uno).
  useEffect(() => {
    if (edicion || existente || f.nombre.trim().length < 2) return
    const mi = ++seq.current
    const t = setTimeout(() => {
      suggestProducts(f.nombre.trim())
        .then((r) => { if (mi === seq.current) setSugerencias(r.items) })
        .catch(() => { if (mi === seq.current) setSugerencias([]) })
    }, 250)
    return () => clearTimeout(t)
  }, [f.nombre, edicion, existente])

  function elegir(p: Producto) {
    setExistente(p)
    setSugerencias([])
    setF({ ...desdeProducto(p), cantidad: '', distribuidor: '' })
    setErrores({})
  }

  function manejarError(e: unknown) {
    if (e instanceof ApiError) {
      const porCampo: Record<string, string> = {}
      for (const d of e.details) if (d.field && !porCampo[d.field]) porCampo[d.field] = d.message
      setErrores(porCampo)
      setErrorGeneral(Object.keys(porCampo).length ? '' : e.message)
    } else setErrorGeneral('Ocurrió un error inesperado.')
  }

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault()
    setErrores({}); setErrorGeneral(''); setExito(''); setEnviando(true)
    try {
      const pesable = f.tipo === 'pesable'
      if (edicion && producto) {
        await editProduct(producto.codigo, {
          nombre: f.nombre, marca: f.marca, tipo: f.tipo, precio_costo: f.precio_costo, es_oferta: f.es_oferta,
          ...(pesable ? { precio_100g: f.precio_100g, precio_250g: f.precio_250g } : { precio: f.precio }),
        })
        const nuevo = Number(stockPesable)
        if (producto.tipo === 'pesable' && pesable && stockPesable !== '' && nuevo !== producto.stock) {
          await adjustStock(producto.codigo, nuevo)
        }
        notifyProductsChanged()
        onClose()
        return
      }
      const r = await loadProduct(
        { ...f, ...(pesable ? { precio: '' } : { precio_100g: '', precio_250g: '' }) },
        existente?.codigo,
      )
      notifyProductsChanged()
      setExito(
        r.accion === 'created'
          ? `Producto cargado correctamente (código ${r.codigo}, stock ${r.stock}).`
          : `Stock actualizado correctamente (código ${r.codigo}, stock ${r.stock}).`,
      )
      setF(VACIO)
      setExistente(null)
    } catch (e) {
      manejarError(e)
    } finally {
      setEnviando(false)
    }
  }

  const campo = (k: keyof ProductoInput, label: string, extra: { inputMode?: 'decimal' | 'numeric'; placeholder?: string } = {}) => (
    <label className={errores[k] ? 'campo con-error' : 'campo'}>
      {label}
      <input
        name={k}
        value={String(f[k] ?? '')}
        onChange={(e) => set(k, e.target.value as never)}
        inputMode={extra.inputMode}
        placeholder={extra.placeholder}
        autoComplete="off"
        aria-invalid={!!errores[k]}
      />
      {errores[k] && <span className="error">{errores[k]}</span>}
    </label>
  )

  const pesable = f.tipo === 'pesable'
  const titulo = edicion ? `Editar producto ${producto!.codigo}` : 'Añadir un nuevo producto'

  return (
    <Modal titulo={titulo} onClose={onClose}>
      <form className="form" onSubmit={onSubmit} noValidate>
        {existente && (
          <div className="aviso">
            Sumando stock al producto <strong>{existente.codigo}</strong> (stock actual: {existente.stock}).{' '}
            <button type="button" className="link" onClick={() => { setExistente(null); setF(VACIO) }}>Cargar como nuevo</button>
          </div>
        )}

        <div className="campo-wrap">
          <label className={errores.nombre ? 'campo con-error' : 'campo'}>
            Nombre del producto
            <input
              name="nombre" value={f.nombre} autoComplete="off" aria-invalid={!!errores.nombre}
              onChange={(e) => { set('nombre', e.target.value); if (existente) setExistente(null) }}
            />
            {errores.nombre && <span className="error">{errores.nombre}</span>}
          </label>
          {!edicion && !existente && f.nombre.trim().length >= 2 && sugerencias.length > 0 && (
            <ul className="sugerencias" role="listbox">
              {sugerencias.map((p) => (
                <li key={p.codigo}>
                  <button type="button" onClick={() => elegir(p)}>
                    {p.nombre} · {p.marca} <small>{p.codigo} · stock {p.stock}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="fila">
          {campo('marca', 'Marca')}
          {!edicion && campo('distribuidor', 'Distribuidor')}
        </div>

        <div className="campo">
          <span>Tipo</span>
          <div className="segmentos" role="radiogroup" aria-label="Tipo">
            {(['unitario', 'pesable'] as Tipo[]).map((t) => (
              <button
                type="button" key={t} role="radio" aria-checked={f.tipo === t}
                className={f.tipo === t ? 'activo' : ''} onClick={() => set('tipo', t)}
              >
                {t === 'unitario' ? 'Unitario' : 'Pesable'}
              </button>
            ))}
          </div>
          {errores.tipo && <span className="error">{errores.tipo}</span>}
        </div>

        {pesable ? (
          <div className="fila">
            {campo('precio_100g', 'Precio de venta por 100 gr', { inputMode: 'decimal' })}
            {campo('precio_250g', 'Precio de venta por 250 gr', { inputMode: 'decimal' })}
          </div>
        ) : (
          campo('precio', 'Precio de venta', { inputMode: 'decimal' })
        )}

        <div className="fila">
          {campo('precio_costo', 'Precio del costo', { inputMode: 'decimal' })}
          {edicion
            ? producto!.tipo === 'pesable' && pesable && (
              <label className="campo">
                Stock disponible
                <input value={stockPesable} inputMode="numeric" onChange={(e) => setStockPesable(e.target.value)} />
              </label>
            )
            : campo('cantidad', 'Cantidad ingresada', { inputMode: 'numeric' })}
        </div>

        <label className="check">
          <input type="checkbox" checked={f.es_oferta} onChange={(e) => set('es_oferta', e.target.checked)} />
          Es una oferta
        </label>

        {errorGeneral && <div className="error" role="alert">{errorGeneral}</div>}
        {exito && <div className="exito" role="status">{exito}</div>}

        <div className="acciones">
          <button type="button" className="btn secundario" onClick={onClose}>{edicion ? 'Cancelar' : 'Cerrar'}</button>
          <button type="submit" className="btn" disabled={enviando}>
            {enviando ? 'Guardando…' : edicion ? 'Guardar cambios' : existente ? 'Sumar stock' : 'Guardar producto'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
