/**
 * Lógica de la calculadora compartida por el formulario de producto y el panel. Acá NO se calcula el precio
 * sugerido (lo hace el backend): solo se validan los datos, se arma el pedido y se calcula la ganancia de un
 * precio ya escrito.
 */
import type { Modalidad, PricePreview, PricePreviewInput, Producto } from '../api/products'

/** Datos de pieza que se guardan en el producto. */
export const CAMPOS_PIEZA = ['peso_pieza_kg', 'merma_pct', 'margen_kg_pct', 'margen_menor_250_pct', 'margen_desde_250_pct'] as const
export type CampoPieza = (typeof CAMPOS_PIEZA)[number]
/** Todo lo que se escribe para calcular. `margen_pct` es el % de los unitarios (no se guarda). */
export type CampoCalculo = CampoPieza | 'precio_costo' | 'margen_pct'
export type DatosCalculo = Record<CampoCalculo, string>

export const DATOS_VACIOS: DatosCalculo = {
  precio_costo: '', peso_pieza_kg: '', merma_pct: '', margen_pct: '', margen_kg_pct: '', margen_menor_250_pct: '', margen_desde_250_pct: '',
}

/** Precios de venta que corresponden a una modalidad. */
export const PRECIOS_DE: Record<Modalidad, ('precio' | 'precio_100g' | 'precio_250g')[]> = {
  unidad: ['precio'], kilo: ['precio'], tramos: ['precio_100g', 'precio_250g'],
}

/** Datos de pieza que se guardan según la modalidad (los demás no se envían). */
export const camposDe = (modalidad: Modalidad | null): CampoPieza[] => {
  if (modalidad === 'kilo') return ['peso_pieza_kg', 'merma_pct', 'margen_kg_pct']
  if (modalidad === 'tramos') return ['peso_pieza_kg', 'merma_pct', 'margen_menor_250_pct', 'margen_desde_250_pct']
  return []
}

/** Con espacios de no separación, para que no se corte en pantallas angostas. */
export const CADA_100_G = 'cada\u00a0100\u00a0g'

/** Número → texto de un campo, con coma decimal; vacío si no hay dato. Con 3 decimales (pesos) no rellena con ceros. */
export function numeroATexto(n: number | null | undefined, decimales = 2): string {
  if (n === null || n === undefined) return ''
  if (Number.isInteger(n)) return String(n)
  const fijo = n.toFixed(decimales)
  return (decimales > 2 ? String(Number(fijo)) : fijo).replace('.', ',')
}

/** Texto con coma o punto → número; `error` si está escrito mal (vacío no es error). */
export function leerNumero(texto: string, decimales = 2): { valor: number | null; error: string } {
  const t = texto.trim()
  if (t === '') return { valor: null, error: '' }
  if (/^-\s*\d/.test(t)) return { valor: null, error: 'No puede ser negativo.' }
  if (!new RegExp(`^\\d+([.,]\\d{1,${decimales}})?$`).test(t)) {
    return { valor: null, error: 'Usá solo números, con coma para los decimales y sin separar los miles.' }
  }
  return { valor: Number(t.replace(',', '.')), error: '' }
}

/** Máximos que acepta el servidor (el de la merma se controla aparte). */
function maximoDe(campo: CampoCalculo): [number, string] {
  if (campo === 'precio_costo') return [9_999_999.99, 'El costo no puede superar $ 9.999.999,99.']
  if (campo === 'peso_pieza_kg') return [999_999.999, 'El peso no puede superar 999999,999 kg.']
  return [9999.99, 'El % de ganancia no puede superar 9999,99.']
}

function leerCampo(campo: CampoCalculo, texto: string) {
  const leido = leerNumero(texto, campo === 'peso_pieza_kg' ? 3 : 2)
  if (campo === 'merma_pct' && leido.valor !== null && leido.valor >= 100) return { valor: null, error: 'La merma tiene que ser menor a 100%.' }
  if (campo === 'peso_pieza_kg' && leido.valor === 0) return { valor: null, error: 'El peso tiene que ser mayor a 0.' }
  const [maximo, error] = maximoDe(campo)
  if (leido.valor !== null && leido.valor > maximo) return { valor: null, error }
  return leido
}

export interface Evaluacion {
  errores: Partial<Record<CampoCalculo, string>>
  /** Costo con el que se calcula (el escrito o, si está vacío en un producto existente, el guardado). */
  costo: number | null
  usaCostoGuardado: boolean
  peso: number | null
  merma: number
  /** Pedido de precio sugerido; null = no corresponde llamar al servidor. */
  request: PricePreviewInput | null
  /** Por qué no hay precio sugerido (vacío si no falta nada). */
  falta: string
}

export function evaluarDatos(modalidad: Modalidad | null, datos: DatosCalculo, guardado: Producto | null): Evaluacion {
  const errores: Evaluacion['errores'] = {}
  const valores: Partial<Record<CampoCalculo, number>> = {}
  const margenes: CampoCalculo[] =
    modalidad === 'unidad' ? ['margen_pct'] : camposDe(modalidad).filter((c) => c.startsWith('margen'))
  const campos: CampoCalculo[] = modalidad === 'unidad' ? margenes : camposDe(modalidad)
  const textoCosto = datos.precio_costo.trim()
  for (const campo of textoCosto === '-' ? campos : ['precio_costo' as const, ...campos]) {
    const { valor, error } = leerCampo(campo, datos[campo])
    if (error) errores[campo] = error
    else if (valor !== null) valores[campo] = valor
  }

  const usaCostoGuardado = textoCosto === '' && (guardado?.precio_costo ?? null) !== null
  const costo = usaCostoGuardado ? guardado!.precio_costo : valores.precio_costo ?? null
  const peso = valores.peso_pieza_kg ?? null
  const merma = valores.merma_pct ?? 0
  const pesable = modalidad === 'kilo' || modalidad === 'tramos'
  const invalido = Object.keys(errores).length > 0
  const sinMargen = margenes.every((c) => valores[c] === undefined)

  let falta = ''
  if (invalido) falta = 'Corregí el dato marcado para ver el precio sugerido.'
  else if (costo === null) {
    falta = textoCosto === '-' || guardado?.precio_costo === null
      ? 'Este producto está sin costo, así que no hay precio sugerido.'
      : 'Cargá el costo para ver el precio sugerido.'
  } else if (costo === 0) falta = 'Con costo $0 no se puede calcular la ganancia ni sugerir un precio.'
  else if (pesable && peso === null) falta = 'Cargá el peso de la pieza para ver el precio sugerido.'
  else if (sinMargen) falta = 'Cargá el % de ganancia para ver el precio sugerido.'

  // En pesables se consulta aun sin %: la respuesta trae el costo por kilo, que se usa para la ganancia.
  let request: PricePreviewInput | null = null
  if (modalidad && !invalido && costo && (pesable ? peso !== null : !sinMargen)) {
    request = { modalidad, precio_costo: String(costo) }
    for (const campo of campos) if (valores[campo] !== undefined) request[campo as CampoPieza | 'margen_pct'] = String(valores[campo])
  }
  return { errores, costo, usaCostoGuardado, peso, merma, request, falta }
}

/** Datos de cálculo de un producto guardado (el % de los unitarios no se guarda). */
export function datosDe(p: Producto): DatosCalculo {
  return {
    precio_costo: numeroATexto(p.precio_costo), peso_pieza_kg: numeroATexto(p.peso_pieza_kg, 3), merma_pct: numeroATexto(p.merma_pct), margen_pct: '',
    margen_kg_pct: numeroATexto(p.margen_kg_pct), margen_menor_250_pct: numeroATexto(p.margen_menor_250_pct),
    margen_desde_250_pct: numeroATexto(p.margen_desde_250_pct),
  }
}

export const modalidadGuardada = (p: Producto): Modalidad =>
  p.tipo === 'unitario' ? 'unidad' : p.precio_100g !== null ? 'tramos' : 'kilo'

/**
 * Datos de pieza a enviar al guardar: solo los de la modalidad. Uno que tenía valor y quedó vacío va en `null`
 * (borrar); uno que nunca tuvo valor no se envía.
 */
export function datosPiezaAEnviar(
  modalidad: Modalidad | null,
  actual: Partial<Record<CampoPieza, string | null>>,
  anterior: Partial<Record<CampoPieza, string | null>>,
) {
  const out: Partial<Record<CampoPieza, string | null>> = {}
  for (const campo of camposDe(modalidad)) {
    const texto = (actual[campo] ?? '').trim()
    if (texto) out[campo] = texto
    else if ((anterior[campo] ?? '').trim()) out[campo] = null
  }
  return out
}

/** Precios sugeridos (solo los calculados) de una respuesta. */
export function preciosSugeridos(modalidad: Modalidad | null, data: PricePreview | null) {
  return modalidad && data ? PRECIOS_DE[modalidad].flatMap((clave) => (data[clave] === null ? [] : [{ clave, valor: data[clave] }])) : []
}

/** Cambió el costo, el peso o la merma respecto de lo guardado (con la misma forma de vender). */
export function cambiaronDatos(p: Producto, modalidad: Modalidad | null, ev: Evaluacion) {
  if (modalidad !== modalidadGuardada(p) || ev.costo === null) return false
  if (ev.costo !== p.precio_costo) return true
  return modalidad !== 'unidad' && (ev.peso !== (p.peso_pieza_kg ?? null) || ev.merma !== (p.merma_pct ?? 0))
}

export interface LineaGanancia {
  clave: string
  /** Rótulo del tramo (vacío si hay un solo precio). */
  tramo: string
  pct: number
  /** Ganancia en pesos (negativa si hay pérdida). */
  monto: number
  por: string
  /** Ganancia anterior, solo si era mayor que la actual. */
  antes: number | null
}

const redondear = (pct: number) => Math.round(pct * 10) / 10

/**
 * Ganancia de cada precio escrito. `costoBase` es el costo por unidad (unitarios) o por kilo (pesables).
 * `anterior` (precios y costo guardados) se pasa solo si cambiaron los datos.
 */
export function ganancias(
  modalidad: Modalidad | null,
  precios: Partial<Record<'precio' | 'precio_100g' | 'precio_250g', number | null>>,
  costoBase: number | null,
  anterior?: { producto: Producto; costoBase: number | null } | null,
): LineaGanancia[] {
  if (!modalidad || !costoBase) return []
  // En tramos los precios son cada 100 g.
  const porcion = modalidad === 'tramos' ? 0.1 : 1
  const por = modalidad === 'unidad' ? 'por unidad' : modalidad === 'kilo' ? 'por kilo' : CADA_100_G
  return PRECIOS_DE[modalidad].flatMap((clave) => {
    const precio = precios[clave]
    if (precio === null || precio === undefined) return []
    const pct = redondear((precio / (costoBase * porcion) - 1) * 100)
    const viejo = anterior?.producto[clave]
    const antes = anterior?.costoBase && viejo !== null && viejo !== undefined ? redondear((viejo / (anterior.costoBase * porcion) - 1) * 100) : null
    const tramo = clave === 'precio_100g' ? '100 g' : clave === 'precio_250g' ? 'Desde 250 g' : ''
    // A centavos: una diferencia menor no es ganancia ni pérdida.
    const monto = Math.round((precio - costoBase * porcion) * 100) / 100
    return [{ clave, tramo, pct, monto, por, antes: antes !== null && antes > pct ? antes : null }]
  })
}

export const formatPct = (pct: number) => `${String(pct === 0 ? 0 : pct).replace('.', ',')}%`
