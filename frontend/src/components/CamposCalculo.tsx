import { useId, type ReactNode } from 'react'
import type { Modalidad, Producto } from '../api/products'
import { leerNumero, type CampoCalculo, type DatosCalculo } from '../utils/calculo'

const SIN_PESO = 'A este producto le falta el peso de la pieza. Cargalo y revisá que el costo sea el de la pieza entera: antes podía estar cargado por kilo.'
const AYUDA_COSTO = 'Vacío: no se informa. Un guion (-): sin costo.'

interface Props {
  modalidad: Modalidad | null
  pesable: boolean
  valores: DatosCalculo
  /** Errores de validación en vivo. */
  errores: Partial<Record<CampoCalculo, string>>
  /** Errores devueltos al guardar (tienen prioridad). */
  erroresServidor?: Record<string, string>
  onChange: (campo: CampoCalculo, valor: string) => void
  /** Producto existente sobre el que se está calculando. */
  guardado: Producto | null
}

/** Campos de costo y ganancia, según la forma de vender. Los usan el formulario de producto y la calculadora. */
export default function CamposCalculo({ modalidad, pesable, valores, errores, erroresServidor = {}, onChange, guardado }: Props) {
  const uid = useId()

  const campo = (key: CampoCalculo, label: string, placeholder: string, help?: string, inputMode: 'decimal' | 'text' = 'decimal') => {
    const error = erroresServidor[key] || errores[key]
    const describedBy = [help ? `${uid}-${key}-ayuda` : '', error ? `${uid}-${key}-error` : ''].filter(Boolean).join(' ')
    return (
      <div className={error ? 'campo con-error' : 'campo'}>
        <label htmlFor={`${uid}-${key}`}>{label}</label>
        <input
          id={`${uid}-${key}`} name={key} value={valores[key]} inputMode={inputMode} autoComplete="off" placeholder={placeholder}
          aria-invalid={!!error} aria-describedby={describedBy || undefined}
          onChange={(e) => onChange(key, e.target.value)}
        />
        {error && <span className="error" id={`${uid}-${key}-error`}>{error}</span>}
        {help && <span className="ayuda" id={`${uid}-${key}-ayuda`}>{help}</span>}
      </div>
    )
  }

  let aviso: ReactNode = null
  if (guardado && (guardado.tipo === 'pesable') !== pesable) {
    aviso = pesable
      ? 'Cambiaste a pesable. Cargá de nuevo el precio de venta y revisá el costo: tiene que ser el de la pieza entera.'
      : 'Cambiaste a unitario. Cargá de nuevo el precio de venta y revisá el costo: tiene que ser el de una unidad.'
  } else if (pesable && guardado && guardado.precio_costo !== null && (guardado.peso_pieza_kg ?? null) === null && !valores.peso_pieza_kg.trim()) {
    aviso = SIN_PESO
  }

  const menor = leerNumero(valores.margen_menor_250_pct).valor
  const desde = leerNumero(valores.margen_desde_250_pct).valor

  return (
    <>
      <div className="aviso" role="status">{aviso}</div>
      {pesable
        ? campo('precio_costo', 'Costo de la pieza entera', 'Ej.: 20000', `Lo que pagaste por una pieza, no por el kilo. ${AYUDA_COSTO}`, 'text')
        : campo('precio_costo', 'Costo por unidad', 'Ej.: 900', `Lo que te cuesta una unidad. ${AYUDA_COSTO}`, 'text')}
      {!pesable && campo('margen_pct', '% de ganancia sobre el costo', 'Ej.: 40')}
      {pesable && (
        <div className="fila">
          {campo('peso_pieza_kg', 'Peso de la pieza, en kg', 'Ej.: 4')}
          {campo('merma_pct', 'Merma, en % (lo que se pierde)', '0')}
        </div>
      )}
      {modalidad === 'kilo' && campo('margen_kg_pct', '% de ganancia sobre el costo', 'Ej.: 40')}
      {modalidad === 'tramos' && (
        <>
          <div className="fila">
            {campo('margen_menor_250_pct', '% de ganancia: menos de 250 g', 'Ej.: 60')}
            {campo('margen_desde_250_pct', '% de ganancia: llevando 250 g o más', 'Ej.: 30', 'Es el descuento por llevar un cuarto o más.')}
          </div>
          <div className="aviso" role="status">
            {menor !== null && desde !== null && desde > menor && 'El % llevando 250 g o más es mayor que el de menos de 250 g. Revisá los dos.'}
          </div>
        </>
      )}
    </>
  )
}
