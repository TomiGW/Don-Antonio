import { useState, type ChangeEvent } from 'react'
import {
  cancelImport, commitImport, downloadTemplate, dryRunImport, notifyProductsChanged,
  type CommitResult, type DryRunResult, type RowIssue,
} from '../api/products'
import { errorMessage } from '../utils/apiErrors'
import Modal from './Modal'

/** Pasos del pop up: elegir archivo → revisar el informe de validación → carga completada. */
type Fase = 'elegir' | 'revisar' | 'listo'

/** Lista de errores o advertencias por fila del Excel (no se muestra si no hay ninguno). */
function Lista({ titulo, items, total, truncado, clase }: { titulo: string; items: RowIssue[]; total: number; truncado: boolean; clase: string }) {
  if (!total) return null
  return (
    <section className={`issues ${clase}`}>
      <h3>{titulo} ({total})</h3>
      <ul>
        {items.map((i, n) => (
          <li key={n}>
            <strong>Fila {i.row}</strong>{i.codigo ? ` · ${i.codigo}` : ''}: {i.message}
          </li>
        ))}
      </ul>
      {truncado && <p className="apagado">Se muestran los primeros {items.length}.</p>}
    </section>
  )
}

/**
 * Pop up "Cargar varios productos" (Excel). Primero se valida el archivo (dry-run) y se muestra el resumen;
 * recién al continuar se guarda. Si hay errores no se puede continuar.
 */
export default function ImportModal({ onClose }: { onClose: () => void }) {
  const [fase, setFase] = useState<Fase>('elegir')
  const [archivo, setArchivo] = useState<File | null>(null)
  const [resultado, setResultado] = useState<DryRunResult | null>(null)
  const [commit, setCommit] = useState<CommitResult | null>(null)
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)

  function elegir(e: ChangeEvent<HTMLInputElement>) {
    setArchivo(e.target.files?.[0] ?? null)
    setError('')
  }

  async function procesar() {
    if (!archivo) return
    if (!/\.xlsx$/i.test(archivo.name)) { setError('El formato del archivo no es compatible. Solo se admiten archivos Excel (.xlsx).'); return }
    setOcupado(true); setError('')
    try {
      setResultado(await dryRunImport(archivo))
      setFase('revisar')
    } catch (e) { setError(errorMessage(e)) } finally { setOcupado(false) }
  }

  async function continuar() {
    if (!resultado?.batchId) return
    setOcupado(true); setError('')
    try {
      setCommit(await commitImport(resultado.batchId))
      notifyProductsChanged()
      setFase('listo')
    } catch (e) { setError(errorMessage(e)) } finally { setOcupado(false) }
  }

  async function cancelar() {
    // Si hay un lote pendiente se descarta en el servidor; si falla no importa, vence solo a los 30 min.
    if (fase === 'revisar' && resultado?.batchId) await cancelImport(resultado.batchId).catch(() => {})
    onClose()
  }

  async function plantilla() {
    try { await downloadTemplate() } catch (e) { setError(errorMessage(e)) }
  }

  return (
    <Modal titulo="Cargar varios productos" onClose={cancelar} ancho={680}>
      {fase === 'elegir' && (
        <div className="form">
          <p className="apagado">
            Subí un archivo Excel (.xlsx) con los productos. Antes de guardar vas a ver un resumen con las advertencias o errores.{' '}
            <button type="button" className="link" onClick={plantilla}>Descargar plantilla</button>
          </p>
          <input type="file" accept=".xlsx" onChange={elegir} aria-label="Archivo Excel" />
          {error && <div className="error" role="alert">{error}</div>}
          <div className="acciones">
            <button className="btn secundario" onClick={cancelar}>Cancelar</button>
            <button className="btn" disabled={!archivo || ocupado} onClick={procesar}>{ocupado ? 'Procesando…' : 'Procesar archivo'}</button>
          </div>
        </div>
      )}

      {fase === 'revisar' && resultado && (
        <div className="form">
          <div className="resumen">
            <div><strong>{resultado.summary.totalRows}</strong><span>filas</span></div>
            <div><strong>{resultado.summary.newProducts}</strong><span>nuevos</span></div>
            <div><strong>{resultado.summary.existingProducts}</strong><span>existentes</span></div>
            <div><strong>{resultado.summary.unitsToAdd}</strong><span>unidades a sumar</span></div>
          </div>
          <Lista titulo="Errores" clase="issues-error" items={resultado.errors} total={resultado.totalErrors} truncado={resultado.errorsTruncated} />
          <Lista titulo="Advertencias" clase="issues-warn" items={resultado.warnings} total={resultado.totalWarnings} truncado={resultado.warningsTruncated} />
          {resultado.canContinue
            ? <p>{resultado.totalWarnings ? 'Hay advertencias, pero podés continuar.' : 'El archivo está listo para cargarse.'}</p>
            : <p className="error">Corregí los errores en el archivo y volvé a procesarlo: no se puede continuar.</p>}
          {error && <div className="error" role="alert">{error}</div>}
          <div className="acciones">
            <button className="btn secundario" onClick={cancelar}>Cancelar carga</button>
            {!resultado.canContinue && (
              <button className="btn secundario" onClick={() => { setResultado(null); setArchivo(null); setFase('elegir') }}>Elegir otro archivo</button>
            )}
            <button className="btn" disabled={!resultado.canContinue || ocupado} onClick={continuar}>{ocupado ? 'Guardando…' : 'Continuar'}</button>
          </div>
        </div>
      )}

      {fase === 'listo' && commit && (
        <div className="form">
          <div className="exito" role="status">
            Carga completada: {commit.created} {commit.created === 1 ? 'producto nuevo añadido' : 'productos nuevos añadidos'}
            {commit.updated ? `, ${commit.updated} actualizados` : ''}; {commit.stockAdded} unidades sumadas al stock.
          </div>
          <div className="acciones"><button className="btn" onClick={onClose}>Cerrar</button></div>
        </div>
      )}
    </Modal>
  )
}
