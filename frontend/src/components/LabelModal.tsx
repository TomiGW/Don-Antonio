import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import { suggestProducts, type Producto } from '../api/products'
import { PESO_MAX_G, PESO_MIN_G, previewLabel, printLabel, type LabelPreview } from '../api/labels'
import Modal from './Modal'

const money = (n: number) => n.toLocaleString('es-AR', { style: 'currency', currency: 'ARS' })
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** Peso en gramos si el texto es un entero valido (sin rango), si no null. */
const parsePeso = (s: string) => (/^\d{1,6}$/.test(s.trim()) ? Number(s.trim()) : null)

export default function LabelModal({ onClose }: { onClose: () => void }) {
  const [codigo, setCodigo] = useState('')
  const [nombre, setNombre] = useState('')
  const [peso, setPeso] = useState('')
  const [producto, setProducto] = useState<Producto | null>(null)
  const [sugerencias, setSugerencias] = useState<Producto[]>([])
  const [preview, setPreview] = useState<LabelPreview | null>(null)
  const [errores, setErrores] = useState<Record<string, string>>({})
  const [errorGeneral, setErrorGeneral] = useState('')
  const [exito, setExito] = useState('')
  const [enviando, setEnviando] = useState(false)
  const seqNombre = useRef(0)
  const seqCodigo = useRef(0)
  const seqPreview = useRef(0)

  const pesable = producto?.tipo === 'pesable'
  const pesoNum = parsePeso(peso)
  const pesoValido = pesoNum !== null && pesoNum >= PESO_MIN_G && pesoNum <= PESO_MAX_G
  // Solo se muestra el calculo si corresponde al producto y peso actuales.
  const listo = !!producto && (pesable ? pesoValido : true)
  const vista = listo && preview?.codigo === producto.codigo && preview?.peso_g === (pesable ? pesoNum : null) ? preview : null
  // La imagen vive solo en memoria (data URI dentro de un <img>: no ejecuta scripts ni se guarda).
  const svgSrc = vista?.svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(vista.svg)}` : null

  function limpiarError(k: string) {
    setErrores((prev) => { if (!prev[k]) return prev; const { [k]: _, ...rest } = prev; return rest })
    setErrorGeneral(''); setExito('')
  }

  function elegir(p: Producto) {
    setProducto(p); setCodigo(p.codigo); setNombre(p.nombre); setSugerencias([]); setPeso(''); setPreview(null)
    setErrores({}); setErrorGeneral('')
  }

  // Autocompletado por nombre (solo mientras no haya producto elegido).
  useEffect(() => {
    if (producto || nombre.trim().length < 2) return // la lista se oculta en el render
    const mi = ++seqNombre.current
    const t = setTimeout(() => {
      suggestProducts(nombre.trim())
        .then((r) => { if (mi === seqNombre.current) setSugerencias(r.items) })
        .catch(() => { if (mi === seqNombre.current) setSugerencias([]) })
    }, 250)
    return () => clearTimeout(t)
  }, [nombre, producto])

  // Si se escribe un codigo existente, se resuelve el producto.
  useEffect(() => {
    const c = codigo.trim()
    if (producto || c.length < 1) return
    const mi = ++seqCodigo.current
    const t = setTimeout(() => {
      suggestProducts(c)
        .then((r) => {
          if (mi !== seqCodigo.current) return
          const p = r.items.find((x) => x.codigo.toLowerCase() === c.toLowerCase())
          if (p) elegir(p)
        })
        .catch(() => undefined)
    }, 300)
    return () => clearTimeout(t)
  }, [codigo, producto])

  // Valor y vista previa calculados por el backend: al elegir un unitario, o al indicar un peso valido en un pesable.
  useEffect(() => {
    if (!producto || (producto.tipo === 'pesable' && !pesoValido)) return // el render ignora previews viejos
    const mi = ++seqPreview.current
    const t = setTimeout(() => {
      previewLabel({ codigo: producto.codigo, ...(producto.tipo === 'pesable' ? { peso_g: pesoNum! } : {}) })
        .then((r) => { if (mi === seqPreview.current) setPreview(r) })
        .catch((e) => { if (mi === seqPreview.current) { setPreview(null); manejarError(e) } })
    }, 250)
    return () => clearTimeout(t)
  }, [producto, peso]) // eslint-disable-line react-hooks/exhaustive-deps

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
    setErrores({}); setErrorGeneral(''); setExito('')
    if (!producto) {
      // Nombre escrito sin elegir de la lista: se intenta resolver por coincidencia exacta.
      if (!nombre.trim()) { setErrores({ nombre: "Falta cargar el siguiente dato: 'nombre'." }); return }
      setEnviando(true)
      try {
        const r = await suggestProducts(nombre.trim())
        const exactos = r.items.filter((x) => norm(x.nombre) === norm(nombre))
        if (exactos.length === 1) elegir(exactos[0]!)
        else if (exactos.length > 1) setErrores({ nombre: 'Hay más de un producto con ese nombre. Elegí uno de la lista.' })
        else setErrores({ nombre: 'No se encontró ese producto. Elegí uno de la lista.' })
      } catch (e) { manejarError(e) } finally { setEnviando(false) }
      return
    }
    if (pesable && !pesoValido) {
      setErrores({ peso_g: pesoNum === null ? "Falta cargar el siguiente dato: 'peso'." : `El peso debe estar entre ${PESO_MIN_G} g y ${PESO_MAX_G / 1000} kg.` })
      return
    }
    setEnviando(true)
    try {
      const r = await printLabel({ codigo: producto.codigo, ...(pesable ? { peso_g: pesoNum! } : {}) })
      setExito(`Etiqueta enviada a la impresora (${r.codigo} · ${money(r.precio)}).`)
      setCodigo(''); setNombre(''); setPeso(''); setProducto(null); setPreview(null)
    } catch (e) {
      manejarError(e)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Modal titulo="Generar una nueva etiqueta" onClose={onClose}>
      <form className="form" onSubmit={onSubmit} noValidate>
        <label className={errores.codigo ? 'campo con-error' : 'campo'}>
          Código del producto (opcional)
          <input
            name="codigo" value={codigo} autoComplete="off" maxLength={32}
            onChange={(e) => {
              setCodigo(e.target.value); limpiarError('codigo')
              if (producto) { setProducto(null); setNombre(''); setPeso(''); setPreview(null) }
            }}
          />
          {errores.codigo && <span className="error">{errores.codigo}</span>}
        </label>

        <div className="campo-wrap">
          <label className={errores.nombre ? 'campo con-error' : 'campo'}>
            Nombre del producto
            <input
              name="nombre" value={nombre} autoComplete="off" aria-invalid={!!errores.nombre} maxLength={200}
              onChange={(e) => {
                setNombre(e.target.value); limpiarError('nombre')
                if (producto) { setProducto(null); setCodigo(''); setPeso(''); setPreview(null) }
              }}
            />
            {errores.nombre && <span className="error">{errores.nombre}</span>}
          </label>
          {!producto && nombre.trim().length >= 2 && sugerencias.length > 0 && (
            <ul className="sugerencias" role="listbox">
              {sugerencias.map((p) => (
                <li key={p.codigo}>
                  <button type="button" onClick={() => elegir(p)}>
                    {p.nombre} · {p.marca} <small>{p.codigo} · {p.tipo}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {producto && !pesable && (
          <label className="campo">
            Precio
            <input value={producto.precio === null ? '' : money(producto.precio)} readOnly tabIndex={-1} />
          </label>
        )}

        {pesable && (
          <>
            <label className={errores.peso_g ? 'campo con-error' : 'campo'}>
              Peso (gramos, mínimo {PESO_MIN_G} g)
              <input
                name="peso_g" value={peso} inputMode="numeric" autoComplete="off" maxLength={6}
                aria-invalid={!!errores.peso_g}
                onChange={(e) => { setPeso(e.target.value); limpiarError('peso_g') }}
              />
              {errores.peso_g && <span className="error">{errores.peso_g}</span>}
            </label>
            <div className="fila">
              <label className="campo">
                Valor de venta
                <input value={vista?.precio != null ? money(vista.precio) : ''} readOnly tabIndex={-1} />
              </label>
              <label className="campo">
                Precio por kg
                <input value={vista?.precio_kg != null ? money(vista.precio_kg) : ''} readOnly tabIndex={-1} />
              </label>
            </div>
          </>
        )}

        {producto && (
          <div className="etiqueta-preview" aria-label="Vista previa de la etiqueta">
            {svgSrc
              ? <img src={svgSrc} alt={`Vista previa de la etiqueta de ${producto.nombre}`} width={324} height={258} />
              : <p className="apagado">Ingresá el peso para ver la vista previa de la etiqueta.</p>}
            <small className="apagado">Vista previa aproximada: la impresora usa sus propias fuentes.</small>
          </div>
        )}

        {errorGeneral && <div className="error" role="alert">{errorGeneral}</div>}
        {exito && <div className="exito" role="status">{exito}</div>}

        <div className="acciones">
          <button type="button" className="btn secundario" onClick={onClose}>Cerrar</button>
          <button type="submit" className="btn" disabled={enviando || (pesable && !pesoValido)}>
            {enviando ? 'Imprimiendo…' : 'Imprimir etiqueta'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
