import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import {
  adjustStock, editProduct, listProducts, loadProduct, notifyProductsChanged,
  type Producto, type ProductoInput, type Tipo,
} from '../api/products'
import { ApiError } from '../api/client'
import { useCategories } from '../hooks/useCategories'
import { useCalculo, useGananciaAnterior } from '../hooks/usePricePreview'
import { useProductSuggestions } from '../hooks/useProductSuggestions'
import { errorMessage, formErrorsFrom, withoutKey } from '../utils/apiErrors'
import {
  CAMPOS_PIEZA, datosDe, datosPiezaAEnviar, ganancias, numeroATexto, preciosSugeridos,
  type CampoCalculo, type DatosCalculo,
} from '../utils/calculo'
import { formatMoney, parseMoneyText } from '../utils/format'
import CamposCalculo from './CamposCalculo'
import Ganancia from './Ganancia'
import { IconoCandado } from './Iconos'
import Modal from './Modal'
import PrecioSugerido from './PrecioSugerido'
import SuggestionList, { type SuggestionKeys } from './SuggestionList'

interface Props {
  /** Si viene, el formulario edita ese producto; si no, es una carga nueva. */
  producto?: Producto
  /** Carga nueva precargada desde la calculadora: cuenta como cambios sin guardar. `margen` = % de un unitario. */
  inicial?: { datos: Partial<ProductoInput>; margen: string }
  onClose: () => void
}

const EMPTY_FORM: ProductoInput = {
  nombre: '', marca: '', categoria: '', tipo: 'unitario', descripcion: '', precio: '', precio_100g: '', precio_250g: '',
  precio_costo: '', cantidad: '', distribuidor: '', es_oferta: false,
  peso_pieza_kg: '', merma_pct: '', margen_kg_pct: '', margen_menor_250_pct: '', margen_desde_250_pct: '',
}

/** Mismo tope que acepta el backend en `PATCH /products/:codigo/stock`. */
const MAX_STOCK = 1_000_000
/**
 * Tope del listado al consultar el stock actual. `q` busca en el nombre y en el comienzo del código, así que no hay
 * garantía de que el código exacto entre en los primeros 200; si no aparece, el stock queda bloqueado con un aviso.
 */
const STOCK_LOOKUP_LIMIT = 200

/** Mensajes para los datos obligatorios que faltan (`precio` depende del tipo y se resuelve aparte). */
const MISSING_MESSAGES: Record<string, string> = {
  nombre: 'Escribí el nombre del producto.', marca: 'Escribí la marca.', categoria: 'Elegí una categoría.', tipo: 'Elegí el tipo.',
  precio_100g: 'Escribí el precio por 100 gr.', precio_250g: 'Escribí el precio desde 250 gr.', cantidad: 'Escribí la cantidad ingresada.',
}

/** Para comparar el formulario con lo ya guardado: los textos, sin espacios de los bordes. */
const comparable = (value: unknown) => (typeof value === 'string' ? value.trim() : value)

const IMPORTES = ['precio', 'precio_100g', 'precio_250g', 'precio_costo'] as const

/** En pantalla los importes llevan coma; uno que sigue como estaba guardado se envía igual que se recibió (con punto). */
function importesComoGuardados(form: ProductoInput, p: Producto | null): ProductoInput {
  const out = { ...form }
  for (const campo of IMPORTES) {
    const n = p?.[campo]
    if (n !== null && n !== undefined && out[campo] === numeroATexto(n)) out[campo] = String(n)
  }
  return out
}

/** Precarga el formulario con los datos de un producto (cantidad y distribuidor quedan vacíos: son del nuevo ingreso). */
function formFromProduct(p: Producto): ProductoInput {
  const { margen_pct: _margen, ...calculo } = datosDe(p)
  return {
    ...calculo,
    nombre: p.nombre, marca: p.marca, categoria: p.categoria ?? '', tipo: p.tipo, descripcion: p.descripcion ?? '', precio: numeroATexto(p.precio),
    precio_100g: numeroATexto(p.precio_100g), precio_250g: numeroATexto(p.precio_250g), cantidad: '', distribuidor: '', es_oferta: p.es_oferta,
  }
}

/**
 * El tipo (unitario / pesable) se elige aparte y se combina con cualquier categoría. Precio: unitario → por unidad;
 * pesable de Fiambres → por 100 gr (común y llevando 250 gr o más); pesable de cualquier otra categoría → por kilo.
 * Se puede agregar una categoría nueva desde el mismo formulario.
 *
 * Formulario de producto, en tres modos:
 *  - carga nueva (sin `producto`): crea un producto;
 *  - carga sobre un existente (se elige uno del autocompletado): actualiza sus datos y suma stock;
 *  - edición (`producto`): cambia los datos del catálogo y, si se desbloquea el campo, el stock disponible.
 */
export default function ProductFormModal({ producto, inicial, onClose }: Props) {
  const isEditing = !!producto
  const [form, setForm] = useState<ProductoInput>(() => (producto ? formFromProduct(producto) : { ...EMPTY_FORM, ...inicial?.datos }))
  // Lo último cargado o guardado: si el formulario difiere, se pregunta antes de cerrar.
  const [baseline, setBaseline] = useState(() => (producto ? form : EMPTY_FORM))
  // % de ganancia de los unitarios: solo sirve para el sugerido, no se guarda en el producto.
  const [margen, setMargen] = useState(inicial?.margen ?? '')
  const [baseMargen, setBaseMargen] = useState('')
  const [confirmingClose, setConfirmingClose] = useState(false)
  const [stockValue, setStockValue] = useState(producto ? String(producto.stock) : '')
  // El stock arranca bloqueado en cada apertura para evitar cambios por error.
  const [stockLocked, setStockLocked] = useState(true)
  // Stock vigente en el servidor: se vuelve a consultar al desbloquear y es la base de comparación.
  const [baseStock, setBaseStock] = useState(producto?.stock ?? 0)
  const [checkingStock, setCheckingStock] = useState(false)
  const stockRef = useRef<HTMLInputElement>(null)
  const lockButtonRef = useRef<HTMLButtonElement>(null)
  // Número de la consulta de stock vigente: descarta respuestas que llegan con el modal ya cerrado.
  const stockRequest = useRef(0)
  useEffect(() => () => { stockRequest.current += 1 }, [])
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [generalError, setGeneralError] = useState('')
  const [success, setSuccess] = useState('')
  const [submitting, setSubmitting] = useState(false)
  // Producto existente elegido del autocompletado: la carga suma stock a ese código.
  const [existing, setExisting] = useState<Producto | null>(null)
  const { suggestions, clear: clearSuggestions } = useProductSuggestions(form.nombre, !isEditing && !existing)
  const suggestionKeys = useRef<SuggestionKeys>(null)
  const [activeSuggestion, setActiveSuggestion] = useState<string>()
  const [suggestionListId, setSuggestionListId] = useState<string>()
  /** Base de los ids que enlazan cada campo con su rótulo, ayuda y error. */
  const uid = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  // Se enciende cuando un envío deja errores de campo: hay que llevar el foco al primero.
  const focusInvalid = useRef(false)
  const { categorias, loadError: categoriesFailed, add: addCategory } = useCategories()
  // Alta de categoría nueva: `null` = cerrado; texto = nombre que se está escribiendo.
  const [newCategory, setNewCategory] = useState<string | null>(null)
  const [newCategoryError, setNewCategoryError] = useState('')
  const [addingCategory, setAddingCategory] = useState(false)
  const selectedCategory = categorias.find((c) => c.nombre === form.categoria)
  const isWeighable = form.tipo === 'pesable'
  /** Pesable de una categoría por tramos (Fiambres): precio por 100 gr, común y llevando 250 gr o más. */
  const usesTiers = isWeighable && selectedCategory?.tramos === true
  const price100 = parseMoneyText(String(form.precio_100g ?? ''))
  const price250 = parseMoneyText(String(form.precio_250g ?? ''))
  // Aviso no bloqueante: el precio "llevando 250 gr o más" se espera igual o menor que el común.
  const tierPriceHigher = usesTiers && price100 !== null && price250 !== null && price250 > price100

  // Producto ya guardado sobre el que se trabaja (edición o suma de stock).
  const guardado = producto ?? existing
  // Con una categoría todavía sin cargar no se sabe si va por tramos.
  const modalidad = !isWeighable ? 'unidad' : form.categoria && !selectedCategory ? null : usesTiers ? 'tramos' : 'kilo'
  const datosCalculo: DatosCalculo = {
    precio_costo: form.precio_costo ?? '', peso_pieza_kg: form.peso_pieza_kg ?? '', merma_pct: form.merma_pct ?? '', margen_pct: margen,
    margen_kg_pct: form.margen_kg_pct ?? '', margen_menor_250_pct: form.margen_menor_250_pct ?? '', margen_desde_250_pct: form.margen_desde_250_pct ?? '',
  }
  const calculo = useCalculo(modalidad, datosCalculo, guardado)
  const anterior = useGananciaAnterior(guardado, calculo)
  const lineasGanancia = selectedCategory ? ganancias(
    modalidad,
    { precio: parseMoneyText(String(form.precio ?? '')), precio_100g: price100, precio_250g: price250 },
    calculo.costoBase,
    anterior,
  ) : []
  const sugeridos = preciosSugeridos(modalidad, calculo.preview.data)
  const usandoSugerido = sugeridos.length > 0 && sugeridos.every((s) => parseMoneyText(String(form[s.clave] ?? '')) === s.valor)

  function usarCalculado() {
    for (const { clave, valor } of sugeridos) setField(clave, numeroATexto(valor))
  }

  function setCalculo(campo: CampoCalculo, valor: string) {
    if (campo !== 'margen_pct') return setField(campo, valor)
    setMargen(valor)
    setSuccess('')
  }

  const hasChanges = (Object.keys(EMPTY_FORM) as (keyof ProductoInput)[]).some((key) => comparable(form[key]) !== comparable(baseline[key]))
    || margen.trim() !== baseMargen
    || (!stockLocked && stockValue.trim() !== String(baseStock))
    || (newCategory !== null && newCategory.trim() !== '')

  /** Cierre pedido por la persona (Escape, ×, clic afuera o el botón): no descarta sin preguntar. Mientras guarda lo frena `bloqueado`. */
  function requestClose() {
    if (hasChanges) setConfirmingClose(true)
    else onClose()
  }

  /** Deja el formulario con esos datos y sin cambios pendientes. */
  function resetForm(next: ProductoInput) {
    setForm(next)
    setBaseline(next)
    setMargen('')
    setBaseMargen('')
  }

  useEffect(() => {
    if (!focusInvalid.current) return
    focusInvalid.current = false
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [fieldErrors])

  const focusCategory = () => document.getElementById(`${uid}-categoria`)?.focus()

  function setField<K extends keyof ProductoInput>(key: K, value: ProductoInput[K]) {
    setForm((prev) => ({ ...prev, [key]: value }))
    setFieldErrors((prev) => withoutKey(prev, key))
    setSuccess('')
  }

  /**
   * Un precio por unidad no sirve por peso ni al revés: al cambiar el tipo se vacían los precios de venta para cargarlos
   * de nuevo (lo guardado no cambia hasta guardar). Al volver al tipo de un producto existente, vuelven los suyos.
   */
  function setTipo(tipo: Tipo) {
    const { precio, precio_100g, precio_250g } = guardado?.tipo === tipo ? baseline : EMPTY_FORM
    setForm((prev) => (prev.tipo === tipo ? prev : { ...prev, tipo, precio, precio_100g, precio_250g }))
    setFieldErrors((prev) => ['tipo', 'precio', 'precio_100g', 'precio_250g'].reduce(withoutKey, prev))
    setSuccess('')
  }

  function pickExisting(p: Producto) {
    setExisting(p)
    clearSuggestions()
    resetForm(formFromProduct(p))
    setFieldErrors({})
  }

  /** Solo en carga: ↑/↓/Enter manejan las sugerencias; Enter sin una resaltada pasa a "Marca" sin enviar. */
  function onNameKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (isEditing || e.nativeEvent.isComposing || suggestionKeys.current?.handleKey(e)) return
    if (e.key !== 'Enter') return
    e.preventDefault()
    const marca = e.currentTarget.form?.elements.namedItem('marca')
    if (marca instanceof HTMLInputElement) marca.focus()
  }

  function showError(e: unknown) {
    const { byField, general } = formErrorsFrom(e)
    if (e instanceof ApiError) {
      for (const field of Object.keys(byField)) {
        if (e.details.find((d) => d.field === field)?.code !== 'MISSING') continue
        const message = field === 'precio' ? `Escribí el precio ${isWeighable ? 'por kilo' : 'de venta'}.` : MISSING_MESSAGES[field]
        if (message) byField[field] = message
      }
    }
    focusInvalid.current = Object.keys(byField).length > 0
    setFieldErrors(byField)
    setGeneralError(general)
  }

  /** Crea la categoría escrita, la suma a la lista y la deja elegida en el formulario. */
  async function submitNewCategory() {
    setAddingCategory(true); setNewCategoryError('')
    try {
      const created = await addCategory((newCategory ?? '').trim())
      setField('categoria', created.nombre)
      setNewCategory(null)
      focusCategory()
    } catch (e) {
      setNewCategoryError(errorMessage(e, 'No se pudo crear la categoría.'))
    } finally { setAddingCategory(false) }
  }

  /**
   * Antes de desbloquear consulta el stock actual (puede haber cambiado desde que se abrió la lista);
   * al volver a bloquear se descarta lo escrito.
   */
  async function toggleStockLock(original: Producto) {
    setFieldErrors((prev) => withoutKey(prev, 'stock'))
    if (!stockLocked) {
      setStockValue(String(baseStock))
      setStockLocked(true)
      return
    }
    if (checkingStock) return
    const request = ++stockRequest.current
    setCheckingStock(true)
    try {
      const { items } = await listProducts({ q: original.codigo, limit: STOCK_LOOKUP_LIMIT })
      const current = items.find((p) => p.codigo === original.codigo)
      if (request !== stockRequest.current) return
      if (!current) throw new Error('producto no encontrado')
      setBaseStock(current.stock)
      setStockValue(String(current.stock))
      setStockLocked(false)
      // Solo si la persona no se fue a otro campo mientras se consultaba.
      if (document.activeElement === document.body || document.activeElement === lockButtonRef.current) stockRef.current?.focus()
    } catch {
      if (request === stockRequest.current) {
        setFieldErrors((prev) => ({ ...prev, stock: 'No se pudo consultar el stock actual. Volvé a intentar.' }))
      }
    } finally {
      if (request === stockRequest.current) setCheckingStock(false)
    }
  }

  /** Guarda los cambios de un producto existente (y el stock si se desbloqueó y cambió). */
  async function saveEdit(original: Producto) {
    // Se valida antes de guardar nada, para no dejar el producto a medio actualizar.
    const stockText = stockValue.trim()
    const newStock = Number(stockText)
    if (!stockLocked && (!/^\d+$/.test(stockText) || newStock > MAX_STOCK)) {
      focusInvalid.current = true
      setFieldErrors({ stock: 'Ingresá un número entero entre 0 y 1.000.000, sin puntos ni comas.' })
      return
    }
    const envio = importesComoGuardados(form, original)
    await editProduct(original.codigo, {
      nombre: form.nombre, marca: form.marca, categoria: form.categoria, tipo: form.tipo, descripcion: form.descripcion?.trim() ? form.descripcion : null,
      precio_costo: envio.precio_costo, es_oferta: form.es_oferta,
      ...(usesTiers ? { precio_100g: envio.precio_100g, precio_250g: envio.precio_250g } : { precio: envio.precio }),
      ...datosPiezaAEnviar(modalidad, form, baseline),
    })
    setBaseMargen(margen.trim())
    setBaseline(form) // el catálogo ya quedó guardado, aunque después falle el stock
    try {
      if (!stockLocked && newStock !== baseStock) await adjustStock(original.codigo, newStock)
    } finally {
      notifyProductsChanged() // los datos ya se guardaron, aunque falle el ajuste
    }
    onClose()
  }

  /** Crea el producto o suma stock al existente elegido, y deja el formulario listo para otra carga. */
  async function saveLoad() {
    const sinPieza = importesComoGuardados(form, existing)
    for (const campo of CAMPOS_PIEZA) delete sinPieza[campo]
    const result = await loadProduct(
      { ...sinPieza, ...datosPiezaAEnviar(modalidad, form, baseline), ...(usesTiers ? { precio: '' } : { precio_100g: '', precio_250g: '' }) },
      existing?.codigo,
    )
    notifyProductsChanged()
    setSuccess(
      result.accion === 'created'
        ? `Producto cargado correctamente (código ${result.codigo}, stock ${result.stock}).`
        : `Stock actualizado correctamente (código ${result.codigo}, stock ${result.stock}).`,
    )
    resetForm(EMPTY_FORM)
    setExisting(null)
    nameRef.current?.focus()
  }

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault()
    setFieldErrors({}); setGeneralError(''); setSuccess(''); setSubmitting(true)
    try {
      if (producto) await saveEdit(producto)
      else await saveLoad()
    } catch (e) {
      showError(e)
    } finally {
      setSubmitting(false)
    }
  }

  /** Atributos que enlazan un control con su error (y, si tiene, con su ayuda). */
  const controlProps = (key: string, helpId?: string) => ({
    id: `${uid}-${key}`,
    'aria-invalid': !!fieldErrors[key],
    'aria-describedby': [helpId, fieldErrors[key] ? `${uid}-${key}-error` : undefined].filter(Boolean).join(' ') || undefined,
  })
  const errorText = (key: string) => fieldErrors[key] && <span className="error" id={`${uid}-${key}-error`}>{fieldErrors[key]}</span>
  const fieldClass = (key: string) => (fieldErrors[key] ? 'campo con-error' : 'campo')

  const textField = (key: keyof ProductoInput, label: string, extra: { inputMode?: 'decimal' | 'numeric' | 'text'; help?: string } = {}) => {
    const helpId = extra.help ? `${uid}-${key}-ayuda` : undefined
    return (
      <div className={fieldClass(key)}>
        <label htmlFor={`${uid}-${key}`}>{label}</label>
        <input
          {...controlProps(key, helpId)}
          name={key}
          value={String(form[key] ?? '')}
          onChange={(e) => setField(key, e.target.value as never)}
          inputMode={extra.inputMode}
          autoComplete="off"
        />
        {errorText(key)}
        {extra.help && <span className="ayuda" id={helpId}>{extra.help}</span>}
      </div>
    )
  }

  const title = producto ? `Editar producto ${producto.codigo}` : 'Añadir un nuevo producto'

  return (
    <>
      <Modal titulo={title} onClose={requestClose} bloqueado={submitting}>
        <form className="form form-producto" ref={formRef} onSubmit={onSubmit} noValidate>
          {/* Las regiones `status` existen vacías para que el lector de pantalla anuncie el texto cuando aparece. */}
          <div className="aviso" role="status">
            {existing && (
              <>
                Sumando stock al producto <strong>{existing.codigo}</strong> (stock actual: {existing.stock}).{' '}
                <button type="button" className="link" onClick={() => { setExisting(null); resetForm(EMPTY_FORM); nameRef.current?.focus() }}>Cargar como nuevo</button>
              </>
            )}
          </div>

          <div className="campo-wrap">
            <div className={fieldClass('nombre')}>
              <label htmlFor={`${uid}-nombre`}>Nombre del producto</label>
              <input
                {...controlProps('nombre')}
                ref={nameRef} name="nombre" value={form.nombre} autoComplete="off" autoFocus={!isEditing}
                onChange={(e) => { setField('nombre', e.target.value); if (existing) setExisting(null) }}
                onKeyDown={onNameKeyDown}
                {...(!isEditing && {
                  role: 'combobox', 'aria-autocomplete': 'list' as const, 'aria-expanded': !!suggestionListId,
                  'aria-controls': suggestionListId, 'aria-activedescendant': activeSuggestion,
                })}
              />
              {errorText('nombre')}
            </div>
            <SuggestionList
              items={suggestions} onPick={pickExisting} detail={(p) => `${p.codigo} · stock ${p.stock}`}
              keysRef={suggestionKeys} onActiveChange={setActiveSuggestion} onListChange={setSuggestionListId}
            />
          </div>

          {isEditing ? <div className="fila">{textField('marca', 'Marca')}</div> : (
            <div className="fila">
              {textField('marca', 'Marca')}
              {textField('distribuidor', 'Distribuidor')}
            </div>
          )}

          <div className="fila">
            <div className={fieldClass('categoria')}>
              <label htmlFor={`${uid}-categoria`}>Categoría</label>
              <select
                {...controlProps('categoria', categoriesFailed ? `${uid}-categoria-carga` : undefined)}
                name="categoria" value={form.categoria}
                onChange={(e) => setField('categoria', e.target.value)}
              >
                <option value="">Elegí una categoría</option>
                {categorias.map((c) => <option key={c.id} value={c.nombre}>{c.nombre}</option>)}
              </select>
              {errorText('categoria')}
              {categoriesFailed && <span className="error" id={`${uid}-categoria-carga`}>No se pudieron cargar las categorías. Cerrá y volvé a abrir el formulario.</span>}
            </div>
            <div className={fieldClass('tipo')}>
              <label htmlFor={`${uid}-tipo`}>Tipo</label>
              <select {...controlProps('tipo')} name="tipo" value={form.tipo} onChange={(e) => setTipo(e.target.value as Tipo)}>
                <option value="unitario">Unitario (se vende por unidad)</option>
                <option value="pesable">Pesable (se vende por peso)</option>
              </select>
              {errorText('tipo')}
            </div>
          </div>

          {newCategory === null ? (
            <button type="button" className="link alta-categoria" onClick={() => { setNewCategory(''); setNewCategoryError('') }}>
              + Nueva categoría
            </button>
          ) : (
            <div className="alta-categoria-form">
              <div className={newCategoryError ? 'campo con-error' : 'campo'}>
                <label htmlFor={`${uid}-nueva`}>Nombre de la nueva categoría</label>
                <input
                  id={`${uid}-nueva`} aria-invalid={!!newCategoryError} aria-describedby={newCategoryError ? `${uid}-nueva-error` : undefined}
                  value={newCategory} maxLength={40} autoComplete="off" autoFocus
                  onChange={(e) => { setNewCategory(e.target.value); setNewCategoryError('') }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void submitNewCategory() } }}
                />
                {newCategoryError && <span className="error" id={`${uid}-nueva-error`}>{newCategoryError}</span>}
              </div>
              <div className="acciones">
                <button type="button" className="btn secundario" onClick={() => { setNewCategory(null); focusCategory() }}>Cancelar</button>
                <button type="button" className="btn" disabled={addingCategory || newCategory.trim() === ''} onClick={() => void submitNewCategory()}>
                  {addingCategory ? 'Creando…' : 'Crear categoría'}
                </button>
              </div>
            </div>
          )}

          <section className="bloque" aria-labelledby={`${uid}-costo-titulo`}>
            <h3 id={`${uid}-costo-titulo`}>Costo y ganancia</h3>
            <div className="form">
              <CamposCalculo
                modalidad={modalidad} pesable={isWeighable} valores={datosCalculo} errores={calculo.evaluacion.errores}
                erroresServidor={fieldErrors} onChange={setCalculo} guardado={guardado}
              />
            </div>
            {isWeighable && !form.categoria && <p className="apagado">Elegí una categoría para ver los % de ganancia que corresponden.</p>}
            <PrecioSugerido conTitulo calculo={calculo} yaUsado={usandoSugerido} bloqueado={!selectedCategory} onUsar={usarCalculado} />
          </section>

          {!selectedCategory ? (
            <p className="apagado">
              {parseMoneyText(String(form.precio ?? '')) === null
                ? 'Elegí una categoría para cargar el precio de venta.'
                : `Elegí una categoría para ver el precio de venta (${formatMoney(parseMoneyText(String(form.precio))!)} ya cargado).`}
            </p>
          ) : usesTiers ? (
            <div className="fila">
              {textField('precio_100g', 'Precio de venta por 100 gr', { inputMode: 'decimal' })}
              {textField('precio_250g', 'Precio por 100 gr (desde 250 gr)', { inputMode: 'decimal' })}
            </div>
          ) : (
            textField('precio', isWeighable ? 'Precio de venta por kilo' : 'Precio de venta', { inputMode: 'decimal' })
          )}

          <Ganancia modo="formulario" lineas={lineasGanancia} />
          {usesTiers && (
            <div className="aviso" role="status">
              {tierPriceHigher && 'El precio llevando 250 gr o más es mayor que el común. Revisá que los dos sean por 100 gr.'}
            </div>
          )}

          {producto
            ? (
              <div className={fieldClass('stock')}>
                <label htmlFor="stock-disponible">{isWeighable ? 'Stock disponible (piezas)' : 'Stock disponible'}</label>
                <div className="campo-candado">
                  <input
                    id="stock-disponible" name="stock" ref={stockRef} value={stockValue} readOnly={stockLocked}
                    inputMode="numeric" autoComplete="off" aria-invalid={!!fieldErrors.stock}
                    aria-describedby={fieldErrors.stock ? `${uid}-stock-error` : undefined}
                    onChange={(e) => { setStockValue(e.target.value); setFieldErrors((prev) => withoutKey(prev, 'stock')) }}
                  />
                  <button
                    ref={lockButtonRef} type="button" className="candado" onClick={() => void toggleStockLock(producto)}
                    disabled={checkingStock} aria-busy={checkingStock}
                    aria-label={stockLocked ? 'Desbloquear stock' : 'Bloquear stock'}
                    title={stockLocked ? 'Desbloquear para editar el stock' : 'Bloquear y volver al stock original'}
                  >
                    <IconoCandado abierto={!stockLocked} />
                  </button>
                </div>
                {errorText('stock')}
              </div>
            )
            : textField('cantidad', isWeighable ? 'Cantidad ingresada (piezas)' : 'Cantidad ingresada', { inputMode: 'numeric' })}

          <div className={fieldClass('descripcion')}>
            <label htmlFor={`${uid}-descripcion`}>Descripción (opcional)</label>
            <textarea
              {...controlProps('descripcion')}
              name="descripcion" rows={2} maxLength={500} value={form.descripcion ?? ''}
              onChange={(e) => setField('descripcion', e.target.value)}
            />
            {errorText('descripcion')}
          </div>

          <label className="check">
            <input type="checkbox" checked={form.es_oferta} onChange={(e) => setField('es_oferta', e.target.checked)} />
            Es una oferta
          </label>

          <div className="modal-pie">
            {generalError && <div className="error" role="alert">{generalError}</div>}
            <div className="exito" role="status">{success}</div>

            <div className="acciones">
              <button type="button" className="btn secundario" onClick={requestClose} disabled={submitting}>{isEditing ? 'Cancelar' : 'Cerrar'}</button>
              <button type="submit" className="btn" disabled={submitting}>
                {submitting ? 'Guardando…' : isEditing ? 'Guardar cambios' : existing ? 'Sumar stock' : 'Guardar producto'}
              </button>
            </div>
          </div>
        </form>
      </Modal>
      {confirmingClose && (
        <Modal titulo="¿Cerrar sin guardar?" onClose={() => setConfirmingClose(false)} ancho={440}>
          <div className="form">
            <p>Los datos que cargaste se van a perder.</p>
            <div className="acciones">
              <button type="button" className="btn secundario" autoFocus onClick={() => setConfirmingClose(false)}>Seguir editando</button>
              <button type="button" className="btn peligro" onClick={onClose}>Cerrar sin guardar</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
