import { useState } from 'react'
import ImportModal from './ImportModal'
import ProductFormModal from './ProductFormModal'
import LabelModal from './LabelModal'

/** Qué pop up está abierto (ninguno = null). */
type Abierto = null | 'manual' | 'masiva' | 'etiqueta'

/** Boton "+" flotante (abajo a la derecha) presente en todas las paginas. */
export default function AddMenu() {
  const [menu, setMenu] = useState(false)
  const [abierto, setAbierto] = useState<Abierto>(null)

  function elegir(a: Abierto) {
    setMenu(false)
    setAbierto(a)
  }

  return (
    <>
      <div className="fab-wrap">
        {menu && (
          <div className="fab-menu" role="menu">
            <button role="menuitem" onClick={() => elegir('manual')}>Añadir un nuevo producto</button>
            <button role="menuitem" onClick={() => elegir('masiva')}>Cargar varios productos</button>
            <button role="menuitem" onClick={() => elegir('etiqueta')}>Generar una nueva etiqueta</button>
          </div>
        )}
        <button
          className="fab"
          aria-label="Añadir productos"
          aria-expanded={menu}
          onClick={() => setMenu((m) => !m)}
        >
          {menu ? '×' : '+'}
        </button>
      </div>
      {abierto === 'manual' && <ProductFormModal onClose={() => setAbierto(null)} />}
      {abierto === 'masiva' && <ImportModal onClose={() => setAbierto(null)} />}
      {abierto === 'etiqueta' && <LabelModal onClose={() => setAbierto(null)} />}
    </>
  )
}
