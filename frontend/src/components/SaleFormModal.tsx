import { useEffect, useState, type FormEvent } from 'react'
import { previewLabel, WEIGHT_MAX_G, WEIGHT_MIN_G } from '../api/labels'
import { notifyProductsChanged, type Producto } from '../api/products'
import { createSale, FORMAS_DE_PAGO, notifySalesChanged, type FormaPago, type Venta } from '../api/sales'
import { useProductSuggestions } from '../hooks/useProductSuggestions'
import { errorMessage, formErrorsFrom, withoutKey } from '../utils/apiErrors'
import { formatMoney, parseMoneyText } from '../utils/format'
import Modal from './Modal'
import SuggestionList from './SuggestionList'

/** Línea del carrito: `cantidad` es texto mientras se escribe (unidades, o gramos en fiambres). */
interface Linea { producto: Producto; cantidad: string }

const toCents = (n: number) => Math.round(n * 100)
/** Entero positivo si el texto lo es; si no, null. */
const parseQty = (text: string) => (/^\d{1,7}$/.test(text.trim()) && Number(text) > 0 ? Number(text) : null)

/** Clave de un precio por peso: `codigo:gramos`. */
const clavePrecio = (codigo: string, gramos: number | null) => `${codigo}:${gramos}`

/** Cantidad válida de una línea según el tipo: unidades hasta el stock; gramos dentro del rango de etiquetas. */
function validQty(l: Linea): number | null {
  const q = parseQty(l.cantidad)
  if (q === null) return null
  if (l.producto.tipo === 'pesable') return q >= WEIGHT_MIN_G && q <= WEIGHT_MAX_G ? q : null
  return q <= l.producto.stock ? q : null
}

/**
 * Pop up "Nueva venta": se arma el carrito con el autocompletado, se elige la forma de pago y, en efectivo,
 * con cuánto paga el cliente (el vuelto se calcula en vivo). Unitarios: cantidad en unidades (hasta el stock).
 * Fiambres: peso en gramos; su precio lo calcula el backend (mismo cálculo que las etiquetas) y no descuentan stock.
 * El total definitivo lo vuelve a calcular el backend al confirmar.
 */
export default function SaleFormModal({ onClose, onRegistrada }: { onClose: () => void; onRegistrada?: (venta: Venta) => void }) {
  const [busqueda, setBusqueda] = useState('')
  const [lineas, setLineas] = useState<Linea[]>([])
  const [formaPago, setFormaPago] = useState<FormaPago>('efectivo')
  const [pago, setPago] = useState('')
  // Precio de las líneas por peso, calculado por el backend: clave `codigo:gramos`.
  const [preciosPeso, setPreciosPeso] = useState<Record<string, number>>({})
  // Líneas cuyo precio no se pudo obtener (misma clave): no se vuelven a pedir solas.
  const [fallos, setFallos] = useState<Record<string, { mensaje: string; reintentar: boolean }>>({})
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [generalError, setGeneralError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const { suggestions, clear } = useProductSuggestions(busqueda, true)

  // Pide al backend el precio de cada fiambre con un peso válido que todavía no se calculó.
  useEffect(() => {
    const pendientes = lineas
      .filter((l) => l.producto.tipo === 'pesable' && validQty(l) !== null)
      .map((l) => ({ codigo: l.producto.codigo, gramos: validQty(l)! }))
      .filter((p) => preciosPeso[clavePrecio(p.codigo, p.gramos)] === undefined && !fallos[clavePrecio(p.codigo, p.gramos)])
    if (pendientes.length === 0) return
    const timer = setTimeout(() => {
      for (const p of pendientes) {
        const clave = clavePrecio(p.codigo, p.gramos)
        const fallar = (mensaje: string, reintentar: boolean) => setFallos((prev) => ({ ...prev, [clave]: { mensaje, reintentar } }))
        previewLabel({ codigo: p.codigo, peso_g: p.gramos })
          .then((r) => {
            if (r.precio === null) fallar('Este producto no tiene precio cargado.', false)
            else setPreciosPeso((prev) => ({ ...prev, [clave]: r.precio! }))
          })
          .catch((e) => fallar(errorMessage(e, 'No se pudo calcular el precio.'), true))
      }
    }, 250)
    return () => clearTimeout(timer)
  }, [lineas, preciosPeso, fallos])

  /** Subtotal en centavos de una línea, o null si todavía no se puede calcular. */
  function subtotalCents(l: Linea): number | null {
    const q = validQty(l)
    if (q === null) return null
    if (l.producto.tipo === 'unitario') return toCents(l.producto.precio ?? 0) * q
    const price = preciosPeso[clavePrecio(l.producto.codigo, q)]
    return price === undefined ? null : toCents(price)
  }

  const claveDe = (l: Linea) => clavePrecio(l.producto.codigo, validQty(l))
  const hayFallo = lineas.some((l) => fallos[claveDe(l)])
  const subtotals = lineas.map(subtotalCents)
  const listo = lineas.length > 0 && subtotals.every((s) => s !== null)
  const totalCents = subtotals.reduce<number>((sum, s) => sum + (s ?? 0), 0)
  const pagoNumber = parseMoneyText(pago)
  const vueltoCents = formaPago === 'efectivo' && pagoNumber !== null ? toCents(pagoNumber) - totalCents : null
  const pagoOk = formaPago !== 'efectivo' || (vueltoCents !== null && vueltoCents >= 0)

  function agregar(p: Producto) {
    setLineas((prev) => (prev.some((l) => l.producto.codigo === p.codigo) ? prev : [...prev, { producto: p, cantidad: p.tipo === 'unitario' ? '1' : '' }]))
    setBusqueda(''); clear(); setGeneralError('')
  }

  const setCantidad = (codigo: string, cantidad: string) => {
    setLineas((prev) => prev.map((l) => (l.producto.codigo === codigo ? { ...l, cantidad } : l)))
    setGeneralError('')
  }
  const quitar = (codigo: string) => setLineas((prev) => prev.filter((l) => l.producto.codigo !== codigo))

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault()
    setFieldErrors({}); setGeneralError(''); setSubmitting(true)
    try {
      const venta = await createSale({
        items: lineas.map((l) => ({ codigo: l.producto.codigo, cantidad: validQty(l)! })),
        forma_pago: formaPago,
        ...(formaPago === 'efectivo' ? { pago_cliente: pago.trim() } : {}),
      })
      notifySalesChanged()
      notifyProductsChanged()
      onRegistrada?.(venta)
      onClose()
    } catch (e) {
      const { byField, general } = formErrorsFrom(e)
      setFieldErrors(byField)
      setGeneralError(general || byField.items || byField.cantidad || byField.codigo || errorMessage(e))
    } finally { setSubmitting(false) }
  }

  return (
    <Modal titulo="Nueva venta" onClose={onClose} ancho={680} bloqueado={submitting}>
      <form className="form" onSubmit={onSubmit} noValidate>
        <div className="campo-wrap">
          <label className="campo">
            Agregar producto (nombre o código)
            <input value={busqueda} autoComplete="off" autoFocus onChange={(e) => setBusqueda(e.target.value)} />
          </label>
          <SuggestionList
            items={suggestions} onPick={agregar}
            detail={(p) => (p.tipo === 'pesable' ? `${p.codigo} · por peso` : `${p.codigo} · stock ${p.stock}`)}
          />
        </div>

        {lineas.length === 0 ? (
          <p className="apagado">Todavía no agregaste productos.</p>
        ) : (
          <ul className="carrito">
            {lineas.map((l, i) => {
              const pesable = l.producto.tipo === 'pesable'
              const cantidadInvalida = l.cantidad !== '' && validQty(l) === null
              return (
                <li key={l.producto.codigo}>
                  <div className="carrito-nombre">
                    <strong>{l.producto.nombre}</strong>
                    <span className="apagado">
                      {l.producto.marca} · {l.producto.codigo} · {pesable ? 'se vende por peso' : `stock ${l.producto.stock}`}
                    </span>
                  </div>
                  <label className={cantidadInvalida ? 'campo con-error' : 'campo'}>
                    {pesable ? 'Peso (g)' : 'Cantidad'}
                    <input
                      value={l.cantidad} inputMode="numeric" autoComplete="off" aria-invalid={cantidadInvalida}
                      onChange={(e) => setCantidad(l.producto.codigo, e.target.value)}
                    />
                  </label>
                  <div className="carrito-subtotal">{subtotals[i] === null ? '—' : formatMoney(subtotals[i]! / 100)}</div>
                  <button type="button" className="icon-btn" aria-label={`Quitar ${l.producto.nombre}`} onClick={() => quitar(l.producto.codigo)}>×</button>
                  {pesable && validQty(l) !== null && subtotals[i] === null && (
                    fallos[claveDe(l)] ? (
                      <div className="carrito-estado">
                        <span className="error" role="alert">{fallos[claveDe(l)]!.mensaje}</span>
                        {fallos[claveDe(l)]!.reintentar && (
                          <button
                            type="button" className="btn secundario reintentar" aria-label={`Reintentar precio de ${l.producto.nombre}`}
                            onClick={() => setFallos((prev) => withoutKey(prev, claveDe(l)))}
                          >
                            Reintentar
                          </button>
                        )}
                      </div>
                    ) : <div className="carrito-estado apagado">Calculando…</div>
                  )}
                </li>
              )
            })}
          </ul>
        )}

        <div className="carrito-total"><span>Total</span><strong>{formatMoney(totalCents / 100)}</strong></div>
        {hayFallo && <div className="error">Falta el precio de un producto.</div>}

        <div className="fila">
          <label className={fieldErrors.forma_pago ? 'campo con-error' : 'campo'}>
            Forma de pago
            <select
              value={formaPago}
              onChange={(e) => { setFormaPago(e.target.value as FormaPago); setPago(''); setFieldErrors((p) => withoutKey(p, 'forma_pago')) }}
            >
              {FORMAS_DE_PAGO.map((f) => <option key={f.valor} value={f.valor}>{f.etiqueta}</option>)}
            </select>
          </label>
          {formaPago === 'efectivo' && (
            <label className={fieldErrors.pago_cliente ? 'campo con-error' : 'campo'}>
              Paga con
              <input
                value={pago} inputMode="decimal" autoComplete="off" aria-invalid={!!fieldErrors.pago_cliente}
                onChange={(e) => { setPago(e.target.value); setFieldErrors((p) => withoutKey(p, 'pago_cliente')) }}
              />
              {fieldErrors.pago_cliente && <span className="error">{fieldErrors.pago_cliente}</span>}
            </label>
          )}
        </div>
        {formaPago === 'efectivo' && vueltoCents !== null && (
          vueltoCents >= 0
            ? <div className="aviso">Vuelto a entregar: <strong>{formatMoney(vueltoCents / 100)}</strong></div>
            : <div className="error">El pago es menor al total.</div>
        )}

        <div className="modal-pie">
          {generalError && <div className="error" role="alert">{generalError}</div>}

          <div className="acciones">
            <button type="button" className="btn secundario" onClick={onClose} disabled={submitting}>Cancelar</button>
            <button type="submit" className="btn" disabled={submitting || !listo || !pagoOk}>
              {submitting ? 'Guardando…' : 'Registrar venta'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
