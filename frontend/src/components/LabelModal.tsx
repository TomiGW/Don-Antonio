import { useEffect, useRef, useState, type FormEvent } from 'react'
import { suggestProducts, type Producto } from '../api/products'
import { WEIGHT_MAX_G, WEIGHT_MIN_G, previewLabel, printLabel, type LabelPreview } from '../api/labels'
import { useProductSuggestions } from '../hooks/useProductSuggestions'
import { formErrorsFrom, withoutKey } from '../utils/apiErrors'
import { formatMoney, normalizeText } from '../utils/format'
import Modal from './Modal'
import SuggestionList from './SuggestionList'

/** Peso en gramos si el texto es un entero válido (sin controlar el rango); si no, null. */
const parseWeight = (text: string) => (/^\d{1,6}$/.test(text.trim()) ? Number(text.trim()) : null)

/**
 * Pop up "Generar una nueva etiqueta". El producto se elige por código o por nombre (autocompletado).
 * Unitario: el precio es fijo. Pesable: se pide el peso en gramos. El valor y la vista previa de la etiqueta
 * los calcula el backend (única fuente del cálculo); al confirmar se imprime en la impresora.
 */
export default function LabelModal({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [weight, setWeight] = useState('')
  const [product, setProduct] = useState<Producto | null>(null)
  const [preview, setPreview] = useState<LabelPreview | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [generalError, setGeneralError] = useState('')
  const [success, setSuccess] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const lastCodeLookup = useRef(0)
  const lastPreview = useRef(0)
  const { suggestions, clear: clearSuggestions } = useProductSuggestions(name, !product)

  const isWeighed = product?.tipo === 'pesable'
  const weightG = parseWeight(weight)
  const weightIsValid = weightG !== null && weightG >= WEIGHT_MIN_G && weightG <= WEIGHT_MAX_G
  const isReadyToPreview = !!product && (isWeighed ? weightIsValid : true)
  // Solo se muestra el cálculo si corresponde al producto y peso actuales (descarta vistas previas viejas).
  const currentPreview = isReadyToPreview && preview?.codigo === product.codigo && preview?.peso_g === (isWeighed ? weightG : null) ? preview : null
  // La imagen vive solo en memoria (data URI dentro de un <img>: no ejecuta scripts ni se guarda).
  const previewImageSrc = currentPreview?.svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(currentPreview.svg)}` : null

  function clearFieldError(key: string) {
    setFieldErrors((prev) => withoutKey(prev, key))
    setGeneralError(''); setSuccess('')
  }

  function showError(e: unknown) {
    const { byField, general } = formErrorsFrom(e)
    setFieldErrors(byField)
    setGeneralError(general)
  }

  function chooseProduct(p: Producto) {
    setProduct(p); setCode(p.codigo); setName(p.nombre); clearSuggestions(); setWeight(''); setPreview(null)
    setFieldErrors({}); setGeneralError('')
  }

  /** Cambió el código o el nombre a mano: se descarta el producto elegido y lo que dependía de él. */
  function forgetProduct(keep: 'code' | 'name') {
    setProduct(null); setWeight(''); setPreview(null)
    if (keep === 'code') setName(''); else setCode('')
  }

  // Si se escribe un código existente, se resuelve el producto.
  useEffect(() => {
    const typedCode = code.trim()
    if (product || typedCode.length < 1) return
    const requestId = ++lastCodeLookup.current
    const timer = setTimeout(() => {
      suggestProducts(typedCode)
        .then((r) => {
          if (requestId !== lastCodeLookup.current) return
          const match = r.items.find((x) => x.codigo.toLowerCase() === typedCode.toLowerCase())
          if (match) chooseProduct(match)
        })
        .catch(() => undefined)
    }, 300)
    return () => clearTimeout(timer)
  }, [code, product]) // eslint-disable-line react-hooks/exhaustive-deps

  // Valor y vista previa calculados por el backend: al elegir un unitario, o al indicar un peso válido en un pesable.
  useEffect(() => {
    if (!product || (product.tipo === 'pesable' && !weightIsValid)) return // el render ignora vistas previas viejas
    const requestId = ++lastPreview.current
    const timer = setTimeout(() => {
      previewLabel({ codigo: product.codigo, ...(product.tipo === 'pesable' ? { peso_g: weightG! } : {}) })
        .then((r) => { if (requestId === lastPreview.current) setPreview(r) })
        .catch((e) => { if (requestId === lastPreview.current) { setPreview(null); showError(e) } })
    }, 250)
    return () => clearTimeout(timer)
  }, [product, weight]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Se escribió un nombre sin elegirlo de la lista: se intenta resolver por coincidencia exacta. */
  async function resolveTypedName() {
    if (!name.trim()) { setFieldErrors({ nombre: "Falta cargar el siguiente dato: 'nombre'." }); return }
    setSubmitting(true)
    try {
      const { items } = await suggestProducts(name.trim())
      const exact = items.filter((x) => normalizeText(x.nombre) === normalizeText(name))
      if (exact.length === 1) chooseProduct(exact[0]!)
      else if (exact.length > 1) setFieldErrors({ nombre: 'Hay más de un producto con ese nombre. Elegí uno de la lista.' })
      else setFieldErrors({ nombre: 'No se encontró ese producto. Elegí uno de la lista.' })
    } catch (e) { showError(e) } finally { setSubmitting(false) }
  }

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault()
    setFieldErrors({}); setGeneralError(''); setSuccess('')
    if (!product) return resolveTypedName()
    if (isWeighed && !weightIsValid) {
      setFieldErrors({ peso_g: weightG === null ? "Falta cargar el siguiente dato: 'peso'." : `El peso debe estar entre ${WEIGHT_MIN_G} g y ${WEIGHT_MAX_G / 1000} kg.` })
      return
    }
    setSubmitting(true)
    try {
      const result = await printLabel({ codigo: product.codigo, ...(isWeighed ? { peso_g: weightG! } : {}) })
      setSuccess(`Etiqueta enviada a la impresora (${result.codigo} · ${formatMoney(result.precio)}).`)
      setCode(''); setName(''); setWeight(''); setProduct(null); setPreview(null)
    } catch (e) {
      showError(e)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal titulo="Generar una nueva etiqueta" onClose={onClose}>
      <form className="form" onSubmit={onSubmit} noValidate>
        <label className={fieldErrors.codigo ? 'campo con-error' : 'campo'}>
          Código del producto (opcional)
          <input
            name="codigo" value={code} autoComplete="off" maxLength={32}
            onChange={(e) => { setCode(e.target.value); clearFieldError('codigo'); if (product) forgetProduct('code') }}
          />
          {fieldErrors.codigo && <span className="error">{fieldErrors.codigo}</span>}
        </label>

        <div className="campo-wrap sin-recorte">
          <label className={fieldErrors.nombre ? 'campo con-error' : 'campo'}>
            Nombre del producto
            <input
              name="nombre" value={name} autoComplete="off" aria-invalid={!!fieldErrors.nombre} maxLength={200}
              onChange={(e) => { setName(e.target.value); clearFieldError('nombre'); if (product) forgetProduct('name') }}
            />
            {fieldErrors.nombre && <span className="error">{fieldErrors.nombre}</span>}
          </label>
          <SuggestionList items={suggestions} onPick={chooseProduct} detail={(p) => `${p.codigo} · ${p.tipo}`} />
        </div>

        {product && !isWeighed && (
          <label className="campo">
            Precio
            <input value={product.precio === null ? '' : formatMoney(product.precio)} readOnly tabIndex={-1} />
          </label>
        )}

        {isWeighed && (
          <>
            <label className={fieldErrors.peso_g ? 'campo con-error' : 'campo'}>
              Peso (gramos, mínimo {WEIGHT_MIN_G} g)
              <input
                name="peso_g" value={weight} inputMode="numeric" autoComplete="off" maxLength={6}
                aria-invalid={!!fieldErrors.peso_g}
                onChange={(e) => { setWeight(e.target.value); clearFieldError('peso_g') }}
              />
              {fieldErrors.peso_g && <span className="error">{fieldErrors.peso_g}</span>}
            </label>
            <div className="fila">
              <label className="campo">
                Valor de venta
                <input value={currentPreview?.precio != null ? formatMoney(currentPreview.precio) : ''} readOnly tabIndex={-1} />
              </label>
              <label className="campo">
                Precio por kg
                <input value={currentPreview?.precio_kg != null ? formatMoney(currentPreview.precio_kg) : ''} readOnly tabIndex={-1} />
              </label>
            </div>
          </>
        )}

        {product && (
          <div className="etiqueta-preview" aria-label="Vista previa de la etiqueta">
            {previewImageSrc
              ? <img src={previewImageSrc} alt={`Vista previa de la etiqueta de ${product.nombre}`} width={324} height={258} />
              : <p className="apagado">Ingresá el peso para ver la vista previa de la etiqueta.</p>}
            <small className="apagado">Vista previa aproximada: la impresora usa sus propias fuentes.</small>
          </div>
        )}

        <div className="modal-pie">
          <div className="aviso">Antes de imprimir: colocá el rollo de etiquetas en la impresora. Las facturas usan otro rollo.</div>
          {generalError && <div className="error" role="alert">{generalError}</div>}
          {success && <div className="exito" role="status">{success}</div>}

          <div className="acciones">
            <button type="button" className="btn secundario" onClick={onClose}>Cerrar</button>
            <button type="submit" className="btn" disabled={submitting || (isWeighed && !weightIsValid)}>
              {submitting ? 'Imprimiendo…' : 'Imprimir etiqueta'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
