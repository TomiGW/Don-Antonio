import { useState, type FormEvent } from 'react'
import {
  adjustStock, editProduct, loadProduct, notifyProductsChanged,
  type Producto, type ProductoInput, type Tipo,
} from '../api/products'
import { useCategories } from '../hooks/useCategories'
import { useProductSuggestions } from '../hooks/useProductSuggestions'
import { errorMessage, formErrorsFrom, withoutKey } from '../utils/apiErrors'
import Modal from './Modal'
import SuggestionList from './SuggestionList'

interface Props {
  /** Si viene, el formulario edita ese producto; si no, es una carga nueva. */
  producto?: Producto
  onClose: () => void
}

const EMPTY_FORM: ProductoInput = {
  nombre: '', marca: '', categoria: '', tipo: 'unitario', descripcion: '', precio: '', precio_100g: '', precio_250g: '',
  precio_costo: '', cantidad: '', distribuidor: '', es_oferta: false,
}

const asText = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n))

/** Precarga el formulario con los datos de un producto (cantidad y distribuidor quedan vacíos: son del nuevo ingreso). */
function formFromProduct(p: Producto): ProductoInput {
  return {
    nombre: p.nombre, marca: p.marca, categoria: p.categoria ?? '', tipo: p.tipo, descripcion: p.descripcion ?? '', precio: asText(p.precio),
    precio_100g: asText(p.precio_100g), precio_250g: asText(p.precio_250g), precio_costo: asText(p.precio_costo), cantidad: '', distribuidor: '', es_oferta: p.es_oferta,
  }
}

/**
 * El tipo (unitario / pesable) se elige aparte y se combina con cualquier categoría. Precio: unitario → por unidad;
 * pesable de Fiambres → por 100 gr y 250 gr; pesable de cualquier otra categoría → por kilo.
 * Se puede agregar una categoría nueva desde el mismo formulario.
 *
 * Formulario de producto, en tres modos:
 *  - carga nueva (sin `producto`): crea un producto;
 *  - carga sobre un existente (se elige uno del autocompletado): actualiza sus datos y suma stock;
 *  - edición (`producto`): cambia los datos del catálogo y, en pesables, el stock disponible.
 */
export default function ProductFormModal({ producto, onClose }: Props) {
  const isEditing = !!producto
  const [form, setForm] = useState<ProductoInput>(producto ? formFromProduct(producto) : EMPTY_FORM)
  const [pesableStock, setPesableStock] = useState(producto ? String(producto.stock) : '')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [generalError, setGeneralError] = useState('')
  const [success, setSuccess] = useState('')
  const [submitting, setSubmitting] = useState(false)
  // Producto existente elegido del autocompletado: la carga suma stock a ese código.
  const [existing, setExisting] = useState<Producto | null>(null)
  const { suggestions, clear: clearSuggestions } = useProductSuggestions(form.nombre, !isEditing && !existing)
  const { categorias, loadError: categoriesFailed, add: addCategory } = useCategories()
  // Alta de categoría nueva: `null` = cerrado; texto = nombre que se está escribiendo.
  const [newCategory, setNewCategory] = useState<string | null>(null)
  const [newCategoryError, setNewCategoryError] = useState('')
  const [addingCategory, setAddingCategory] = useState(false)
  const selectedCategory = categorias.find((c) => c.nombre === form.categoria)
  const isWeighable = form.tipo === 'pesable'
  /** Pesable de una categoría por tramos (Fiambres): precio por 100 gr y 250 gr. */
  const usesTiers = isWeighable && selectedCategory?.tramos === true

  function setField<K extends keyof ProductoInput>(key: K, value: ProductoInput[K]) {
    setForm((prev) => ({ ...prev, [key]: value }))
    setFieldErrors((prev) => withoutKey(prev, key))
    setSuccess('')
  }

  function pickExisting(p: Producto) {
    setExisting(p)
    clearSuggestions()
    setForm(formFromProduct(p))
    setFieldErrors({})
  }

  function showError(e: unknown) {
    const { byField, general } = formErrorsFrom(e)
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
    } catch (e) {
      setNewCategoryError(errorMessage(e, 'No se pudo crear la categoría.'))
    } finally { setAddingCategory(false) }
  }

  /** Guarda los cambios de un producto existente (y el stock si es pesable y cambió). */
  async function saveEdit(original: Producto) {
    await editProduct(original.codigo, {
      nombre: form.nombre, marca: form.marca, categoria: form.categoria, tipo: form.tipo, descripcion: form.descripcion?.trim() ? form.descripcion : null,
      precio_costo: form.precio_costo, es_oferta: form.es_oferta,
      ...(usesTiers ? { precio_100g: form.precio_100g, precio_250g: form.precio_250g } : { precio: form.precio }),
    })
    const newStock = Number(pesableStock)
    if (original.tipo === 'pesable' && isWeighable && pesableStock !== '' && newStock !== original.stock) {
      await adjustStock(original.codigo, newStock)
    }
    notifyProductsChanged()
    onClose()
  }

  /** Crea el producto o suma stock al existente elegido, y deja el formulario listo para otra carga. */
  async function saveLoad() {
    const result = await loadProduct(
      { ...form, ...(usesTiers ? { precio: '' } : { precio_100g: '', precio_250g: '' }) },
      existing?.codigo,
    )
    notifyProductsChanged()
    setSuccess(
      result.accion === 'created'
        ? `Producto cargado correctamente (código ${result.codigo}, stock ${result.stock}).`
        : `Stock actualizado correctamente (código ${result.codigo}, stock ${result.stock}).`,
    )
    setForm(EMPTY_FORM)
    setExisting(null)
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

  const textField = (key: keyof ProductoInput, label: string, extra: { inputMode?: 'decimal' | 'numeric' | 'text'; placeholder?: string } = {}) => (
    <label className={fieldErrors[key] ? 'campo con-error' : 'campo'}>
      {label}
      <input
        name={key}
        value={String(form[key] ?? '')}
        onChange={(e) => setField(key, e.target.value as never)}
        inputMode={extra.inputMode}
        placeholder={extra.placeholder}
        autoComplete="off"
        aria-invalid={!!fieldErrors[key]}
      />
      {fieldErrors[key] && <span className="error">{fieldErrors[key]}</span>}
    </label>
  )

  const title = producto ? `Editar producto ${producto.codigo}` : 'Añadir un nuevo producto'
  const showsStockField = isEditing && producto.tipo === 'pesable' && isWeighable

  return (
    <Modal titulo={title} onClose={onClose}>
      <form className="form" onSubmit={onSubmit} noValidate>
        {existing && (
          <div className="aviso">
            Sumando stock al producto <strong>{existing.codigo}</strong> (stock actual: {existing.stock}).{' '}
            <button type="button" className="link" onClick={() => { setExisting(null); setForm(EMPTY_FORM) }}>Cargar como nuevo</button>
          </div>
        )}

        <div className="campo-wrap">
          <label className={fieldErrors.nombre ? 'campo con-error' : 'campo'}>
            Nombre del producto
            <input
              name="nombre" value={form.nombre} autoComplete="off" aria-invalid={!!fieldErrors.nombre}
              onChange={(e) => { setField('nombre', e.target.value); if (existing) setExisting(null) }}
            />
            {fieldErrors.nombre && <span className="error">{fieldErrors.nombre}</span>}
          </label>
          <SuggestionList items={suggestions} onPick={pickExisting} detail={(p) => `${p.codigo} · stock ${p.stock}`} />
        </div>

        <div className="fila">
          {textField('marca', 'Marca')}
          {!isEditing && textField('distribuidor', 'Distribuidor')}
        </div>

        <label className={fieldErrors.categoria ? 'campo con-error' : 'campo'}>
          Categoría
          <select
            name="categoria" value={form.categoria} aria-invalid={!!fieldErrors.categoria}
            onChange={(e) => setField('categoria', e.target.value)}
          >
            <option value="">Elegí una categoría</option>
            {categorias.map((c) => <option key={c.id} value={c.nombre}>{c.nombre}</option>)}
          </select>
          {fieldErrors.categoria && <span className="error">{fieldErrors.categoria}</span>}
          {categoriesFailed && <span className="error">No se pudieron cargar las categorías. Cerrá y volvé a abrir el formulario.</span>}
        </label>

        {newCategory === null ? (
          <button type="button" className="link alta-categoria" onClick={() => { setNewCategory(''); setNewCategoryError('') }}>
            + Nueva categoría
          </button>
        ) : (
          <div className="alta-categoria-form">
            <label className={newCategoryError ? 'campo con-error' : 'campo'}>
              Nombre de la nueva categoría
              <input
                value={newCategory} maxLength={40} autoComplete="off" autoFocus
                onChange={(e) => { setNewCategory(e.target.value); setNewCategoryError('') }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void submitNewCategory() } }}
              />
              {newCategoryError && <span className="error">{newCategoryError}</span>}
            </label>
            <div className="acciones">
              <button type="button" className="btn secundario" onClick={() => setNewCategory(null)}>Cancelar</button>
              <button type="button" className="btn" disabled={addingCategory || newCategory.trim() === ''} onClick={() => void submitNewCategory()}>
                {addingCategory ? 'Creando…' : 'Crear categoría'}
              </button>
            </div>
          </div>
        )}

        <label className={fieldErrors.tipo ? 'campo con-error' : 'campo'}>
          Tipo
          <select name="tipo" value={form.tipo} aria-invalid={!!fieldErrors.tipo} onChange={(e) => setField('tipo', e.target.value as Tipo)}>
            <option value="unitario">Unitario (se vende por unidad)</option>
            <option value="pesable">Pesable (se vende por peso)</option>
          </select>
          {fieldErrors.tipo && <span className="error">{fieldErrors.tipo}</span>}
        </label>

        <label className={fieldErrors.descripcion ? 'campo con-error' : 'campo'}>
          Descripción (opcional)
          <textarea
            name="descripcion" rows={2} maxLength={500} value={form.descripcion ?? ''} aria-invalid={!!fieldErrors.descripcion}
            onChange={(e) => setField('descripcion', e.target.value)}
          />
          {fieldErrors.descripcion && <span className="error">{fieldErrors.descripcion}</span>}
        </label>

        {!selectedCategory ? (
          <p className="apagado">Elegí una categoría para cargar el precio de venta.</p>
        ) : usesTiers ? (
          <div className="fila">
            {textField('precio_100g', 'Precio de venta por 100 gr', { inputMode: 'decimal' })}
            {textField('precio_250g', 'Precio de venta por 250 gr', { inputMode: 'decimal' })}
          </div>
        ) : (
          textField('precio', isWeighable ? 'Precio de venta por kilo' : 'Precio de venta', { inputMode: 'decimal' })
        )}

        <div className="fila">
          {textField('precio_costo', 'Precio del costo (opcional)', { inputMode: 'text', placeholder: "Vacío = no se informa; '-' = sin costo" })}
          {isEditing
            ? showsStockField && (
              <label className="campo">
                Stock disponible
                <input value={pesableStock} inputMode="numeric" onChange={(e) => setPesableStock(e.target.value)} />
              </label>
            )
            : textField('cantidad', 'Cantidad ingresada', { inputMode: 'numeric' })}
        </div>

        <label className="check">
          <input type="checkbox" checked={form.es_oferta} onChange={(e) => setField('es_oferta', e.target.checked)} />
          Es una oferta
        </label>

        <div className="modal-pie">
          {generalError && <div className="error" role="alert">{generalError}</div>}
          {success && <div className="exito" role="status">{success}</div>}

          <div className="acciones">
            <button type="button" className="btn secundario" onClick={onClose}>{isEditing ? 'Cancelar' : 'Cerrar'}</button>
            <button type="submit" className="btn" disabled={submitting}>
              {submitting ? 'Guardando…' : isEditing ? 'Guardar cambios' : existing ? 'Sumar stock' : 'Guardar producto'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
