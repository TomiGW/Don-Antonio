import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  editProduct, listProducts, notifyProductsChanged, onProductsChanged,
  type Modalidad, type Producto, type ProductoInput,
} from '../api/products'
import CamposCalculo from '../components/CamposCalculo'
import Ganancia from '../components/Ganancia'
import Modal from '../components/Modal'
import PageHead from '../components/PageHead'
import PrecioSugerido from '../components/PrecioSugerido'
import ProductFormModal from '../components/ProductFormModal'
import SuggestionList, { type SuggestionKeys } from '../components/SuggestionList'
import { useCategories } from '../hooks/useCategories'
import { useCalculo, useGananciaAnterior, type Calculo } from '../hooks/usePricePreview'
import { useProductSuggestions } from '../hooks/useProductSuggestions'
import { errorMessage } from '../utils/apiErrors'
import {
  CADA_100_G, camposDe, DATOS_VACIOS, datosDe, ganancias, leerNumero, numeroATexto, preciosSugeridos,
  type CampoCalculo, type CampoPieza, type DatosCalculo,
} from '../utils/calculo'
import { formatMoney } from '../utils/format'

/** Panel "Calculadora": estima a cuánto vender un producto cargado o uno suelto. Nada cambia sin confirmar o guardar. */
export default function Calculadora() {
  const [origen, setOrigen] = useState<'cargado' | 'suelto'>('cargado')
  return (
    <div className="calc-pagina">
      <PageHead titulo="Calculadora" subtitulo="Te estima a cuánto vender. No cambia ningún precio sola." />
      {/* Las dos quedan montadas para no perder lo escrito al cambiar de una a otra. */}
      <div hidden={origen !== 'cargado'}>
        <Cargado selector={<Selector origen={origen} onChange={setOrigen} />} visible={origen === 'cargado'} onSuelto={() => setOrigen('suelto')} />
      </div>
      <div hidden={origen !== 'suelto'}>
        <Suelto selector={<Selector origen={origen} onChange={setOrigen} />} visible={origen === 'suelto'} />
      </div>
    </div>
  )
}

function Segmentos<T extends string>({ rotulo, opciones, valor, onChange }: {
  rotulo: string; opciones: [T, string][]; valor: T; onChange: (v: T) => void
}) {
  return (
    <div className="segmentos" role="group" aria-label={rotulo}>
      {opciones.map(([v, texto]) => (
        <button key={v} type="button" className={v === valor ? 'activo' : undefined} aria-pressed={v === valor} onClick={() => onChange(v)}>
          {texto}
        </button>
      ))}
    </div>
  )
}

const Selector = ({ origen, onChange }: { origen: 'cargado' | 'suelto'; onChange: (v: 'cargado' | 'suelto') => void }) => (
  <Segmentos rotulo="Qué calcular" opciones={[['cargado', 'Producto cargado'], ['suelto', 'Producto suelto']]} valor={origen} onChange={onChange} />
)

/** En el celular: resumen fijo del sugerido que lleva a la tarjeta del resultado. */
function BarraSugerido({ calculo, destino }: { calculo: Calculo; destino: React.RefObject<HTMLDivElement | null> }) {
  const sugeridos = preciosSugeridos(calculo.modalidad, calculo.preview.data)
  if (calculo.evaluacion.falta || sugeridos.length === 0) return null
  return (
    <button
      type="button" className="calc-barra"
      onClick={() => { destino.current?.focus({ preventScroll: true }); destino.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }) }}
    >
      <span>Sugerido · ver detalle</span>
      <strong>{sugeridos.map((s) => formatMoney(s.valor)).join(' · ')}{calculo.modalidad === 'tramos' && ` ${CADA_100_G}`}</strong>
    </button>
  )
}

const precioDeHoy = (p: Producto, modalidad: Modalidad) => {
  const dinero = (n: number | null) => (n === null ? 'sin precio' : formatMoney(n))
  if (modalidad === 'tramos') return `${dinero(p.precio_100g)} ${CADA_100_G} · ${dinero(p.precio_250g)} desde 250 g`
  return modalidad === 'kilo' ? `${dinero(p.precio)} el kilo` : dinero(p.precio)
}

const ROTULOS_CAMBIO: Record<string, string> = {
  precio_costo: 'Costo', peso_pieza_kg: 'Peso de la pieza', merma_pct: 'Merma', margen_kg_pct: '% de ganancia',
  margen_menor_250_pct: '% menos de 250 g', margen_desde_250_pct: '% 250 g o más',
}

/** Cómo se muestra un valor en la tabla de confirmación. */
function mostrar(campo: string, n: number | null) {
  if (n === null) return '—'
  if (campo === 'peso_pieza_kg') return `${numeroATexto(n, 3)} kg`
  return campo.startsWith('precio') ? formatMoney(n) : `${numeroATexto(n)}%`
}

interface Cambio { campo: string; rotulo: string; hoy: number | null; nuevo: number | null; envio: string | null }

/** Qué se guardaría al usar el calculado: precios y datos de cálculo distintos de lo guardado. */
function cambiosDe(p: Producto, datos: DatosCalculo, calculo: Calculo): Cambio[] {
  const { modalidad, preview } = calculo
  const cambios: Cambio[] = []
  for (const { clave, valor } of preciosSugeridos(modalidad, preview.data)) {
    const rotulo = clave === 'precio_100g' ? 'Precio 100 g' : clave === 'precio_250g' ? 'Precio 100 g (desde 250 g)' : modalidad === 'kilo' ? 'Precio por kilo' : 'Precio'
    if (valor !== p[clave]) cambios.push({ campo: clave, rotulo, hoy: p[clave], nuevo: valor, envio: numeroATexto(valor) })
  }
  const costo = leerNumero(datos.precio_costo).valor
  if (costo !== null && costo !== p.precio_costo) {
    cambios.push({ campo: 'precio_costo', rotulo: ROTULOS_CAMBIO.precio_costo!, hoy: p.precio_costo, nuevo: costo, envio: datos.precio_costo.trim() })
  }
  for (const campo of camposDe(modalidad)) {
    const texto = datos[campo].trim()
    const nuevo = leerNumero(texto, campo === 'peso_pieza_kg' ? 3 : 2).valor
    const hoy = p[campo] ?? null
    if (nuevo !== hoy) cambios.push({ campo, rotulo: ROTULOS_CAMBIO[campo]!, hoy, nuevo, envio: texto || null })
  }
  return cambios
}

function Cargado({ selector, visible, onSuelto }: { selector: React.ReactNode; visible: boolean; onSuelto: () => void }) {
  const [texto, setTexto] = useState('')
  const [elegido, setElegido] = useState<Producto | null>(null)
  const [datos, setDatos] = useState<DatosCalculo>(DATOS_VACIOS)
  const [confirmando, setConfirmando] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [exito, setExito] = useState('')
  const { categorias } = useCategories()
  const { suggestions, clear, searching, failed, notFound, retry } = useProductSuggestions(texto, !elegido)
  const keys = useRef<SuggestionKeys>(null)
  const [activa, setActiva] = useState<string>()
  const [listaId, setListaId] = useState<string>()
  const buscador = useRef<HTMLInputElement>(null)
  const resultado = useRef<HTMLDivElement>(null)

  const categoria = categorias.find((c) => c.nombre === elegido?.categoria)
  const modalidad: Modalidad | null = !elegido ? null
    : elegido.tipo === 'unitario' ? 'unidad'
      : (categoria?.tramos ?? elegido.precio_100g !== null) ? 'tramos' : 'kilo'
  const calculo = useCalculo(modalidad, datos, elegido)
  const anterior = useGananciaAnterior(elegido, calculo)
  const cambios = elegido ? cambiosDe(elegido, datos, calculo) : []

  // Si los productos cambian (acá o desde el botón "+"), se vuelve a leer el elegido.
  const codigo = elegido?.codigo
  const elegidoActual = useRef(elegido)
  useEffect(() => { elegidoActual.current = elegido })
  useEffect(() => {
    if (!codigo) return
    let cancelado = false
    const off = onProductsChanged(() => {
      listProducts({ q: codigo, limit: 200 })
        .then(({ items }) => {
          const actual = items.find((p) => p.codigo === codigo)
          const previo = elegidoActual.current
          if (cancelado || !actual || previo?.codigo !== codigo) return
          const antes = datosDe(previo)
          const ahora = datosDe(actual)
          setElegido(actual)
          // Solo se actualiza lo que no se tocó: lo escrito sin guardar se conserva.
          setDatos((prev) => Object.fromEntries(
            (Object.keys(prev) as CampoCalculo[]).map((c) => [c, prev[c] === antes[c] ? ahora[c] : prev[c]]),
          ) as DatosCalculo)
        })
        .catch(() => undefined) // queda lo que ya se ve
    })
    return () => { cancelado = true; off() }
  }, [codigo])

  function elegir(p: Producto) {
    setElegido(p); setDatos(datosDe(p)); setTexto(''); clear(); setExito('')
  }
  function cambiarProducto() {
    setElegido(null); setDatos(DATOS_VACIOS); setExito('')
    requestAnimationFrame(() => buscador.current?.focus())
  }
  const escribir = (campo: CampoCalculo, valor: string) => { setDatos((prev) => ({ ...prev, [campo]: valor })); setExito('') }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!e.nativeEvent.isComposing) keys.current?.handleKey(e)
  }

  async function guardar(p: Producto) {
    setGuardando(true); setError('')
    try {
      await editProduct(p.codigo, Object.fromEntries(cambios.map((c) => [c.campo, c.envio])) as Partial<ProductoInput>)
      setElegido({ ...p, ...Object.fromEntries(cambios.map((c) => [c.campo, c.nuevo])) })
      setConfirmando(false)
      setExito('Listo: se guardaron los precios y los datos del cálculo. El stock no cambió.')
      notifyProductsChanged()
    } catch (e) {
      const sinCategoria = p.categoria ? '' : ' Completá los datos del producto desde Productos.'
      setError(errorMessage(e, 'No se pudo guardar. Volvé a intentar.') + sinCategoria)
    } finally { setGuardando(false) }
  }

  const precios = elegido ? { precio: elegido.precio, precio_100g: elegido.precio_100g, precio_250g: elegido.precio_250g } : {}
  const nuevos = Object.fromEntries(preciosSugeridos(modalidad, calculo.preview.data).map((s) => [s.clave, s.valor]))

  return (
    <div className="calc">
      <section className="card form" aria-label="Datos">
        {selector}
        {elegido && modalidad ? (
          <>
            <div className="calc-elegido">
              <div>
                <p><strong>{elegido.nombre}</strong> <span className="apagado">{elegido.codigo}</span></p>
                <p>Hoy: {precioDeHoy(elegido, modalidad)}</p>
              </div>
              <button type="button" className="btn secundario" onClick={cambiarProducto}>Cambiar</button>
            </div>
            <CamposCalculo
              modalidad={modalidad} pesable={modalidad !== 'unidad'} valores={datos} errores={calculo.evaluacion.errores}
              onChange={escribir} guardado={elegido}
            />
          </>
        ) : (
          <>
            <div className="campo-wrap">
              <label className="campo">
                Nombre o código
                <input
                  ref={buscador} value={texto} autoComplete="off" role="combobox" aria-autocomplete="list"
                  aria-expanded={!!listaId} aria-controls={listaId} aria-activedescendant={activa}
                  onChange={(e) => setTexto(e.target.value)} onKeyDown={onKeyDown}
                />
              </label>
              <SuggestionList items={suggestions} onPick={elegir} detail={(p) => p.codigo} keysRef={keys} onActiveChange={setActiva} onListChange={setListaId} />
            </div>
            <div aria-live="polite">
              {searching && <p className="apagado">Buscando…</p>}
              {failed && (
                <>
                  <p className="error">No se pudieron buscar los productos.</p>
                  <button type="button" className="btn secundario" onClick={() => { buscador.current?.focus(); retry() }}>Reintentar</button>
                </>
              )}
              {notFound && (
                <>
                  <p className="apagado">No hay productos con ese nombre.</p>
                  <button type="button" className="btn secundario" onClick={onSuelto}>Calcular como producto suelto</button>
                </>
              )}
            </div>
          </>
        )}
      </section>

      <div className="card form" ref={resultado} tabIndex={-1}>
        <h3>Precio sugerido</h3>
        {!elegido ? (
          <p className="apagado">Elegí un producto para ver su precio sugerido.</p>
        ) : (
          <>
            <PrecioSugerido
              calculo={calculo} yaUsado={cambios.length === 0} onUsar={() => { setError(''); setConfirmando(true) }}
              ayuda="Primero te muestra los cambios y te pide confirmación."
            />
            <Ganancia modo="panel" lineas={ganancias(modalidad, precios, calculo.costoBase)} />
            <div className="exito" role="status">{exito}</div>
          </>
        )}
      </div>

      {visible && elegido && <BarraSugerido calculo={calculo} destino={resultado} />}

      {confirmando && elegido && (
        <Modal titulo="¿Usar el precio calculado?" onClose={() => setConfirmando(false)} ancho={480} bloqueado={guardando}>
          <div className="form calc-confirmar">
            <div className="tabla-wrap">
              <table className="tabla-ventas">
                <thead><tr><th scope="col">Dato</th><th scope="col" className="num">Hoy</th><th scope="col" className="num">Nuevo</th></tr></thead>
                <tbody>
                  {cambios.map((c) => (
                    <tr key={c.campo}>
                      <th scope="row">{c.rotulo}</th>
                      <td className="num">{mostrar(c.campo, c.hoy)}</td>
                      <td className="num">{mostrar(c.campo, c.nuevo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Ganancia
              modo="avisos"
              lineas={ganancias(modalidad, nuevos, calculo.costoBase, anterior)}
            />
            <p>Se cambia solo lo que ves en la tabla. El stock no cambia.</p>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="acciones">
              <button type="button" className="btn secundario" autoFocus disabled={guardando} onClick={() => setConfirmando(false)}>Cancelar</button>
              <button
                type="button" className="btn" disabled={guardando || calculo.preview.pending || cambios.length === 0}
                onClick={() => void guardar(elegido)}
              >
                {guardando ? 'Guardando…' : 'Sí, guardar'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

function Suelto({ selector, visible }: { selector: React.ReactNode; visible: boolean }) {
  const [modalidad, setModalidad] = useState<Modalidad>('unidad')
  const [datos, setDatos] = useState<DatosCalculo>(DATOS_VACIOS)
  const [alta, setAlta] = useState<{ datos: Partial<ProductoInput>; margen: string } | null>(null)
  const { categorias } = useCategories()
  const calculo = useCalculo(modalidad, datos, null)
  const resultado = useRef<HTMLDivElement>(null)

  function usar() {
    const piezas: Partial<Record<CampoPieza, string>> = {}
    for (const campo of camposDe(modalidad)) piezas[campo] = datos[campo].trim()
    setAlta({
      datos: {
        tipo: modalidad === 'unidad' ? 'unitario' : 'pesable',
        categoria: modalidad === 'tramos' ? categorias.find((c) => c.tramos)?.nombre ?? '' : '',
        precio_costo: datos.precio_costo.trim(),
        ...piezas,
        ...Object.fromEntries(preciosSugeridos(modalidad, calculo.preview.data).map((s) => [s.clave, numeroATexto(s.valor)])),
      },
      margen: modalidad === 'unidad' ? datos.margen_pct.trim() : '',
    })
  }

  return (
    <div className="calc">
      <section className="card form" aria-label="Datos">
        {selector}
        <Segmentos
          rotulo="Cómo se vende" opciones={[['unidad', 'Por unidad'], ['kilo', 'Por kilo'], ['tramos', 'Fiambre']]}
          valor={modalidad} onChange={setModalidad}
        />
        <CamposCalculo
          modalidad={modalidad} pesable={modalidad !== 'unidad'} valores={datos} errores={calculo.evaluacion.errores}
          onChange={(campo, valor) => setDatos((prev) => ({ ...prev, [campo]: valor }))} guardado={null}
        />
      </section>

      <div className="card form" ref={resultado} tabIndex={-1}>
        <h3>Precio sugerido</h3>
        <PrecioSugerido
          calculo={calculo} yaUsado={false} onUsar={usar}
          ayuda="Abre el alta de producto con estos datos y precios. Se guarda recién cuando apretás Guardar."
        />
      </div>

      {visible && <BarraSugerido calculo={calculo} destino={resultado} />}
      {alta && <ProductFormModal inicial={alta} onClose={() => setAlta(null)} />}
    </div>
  )
}
