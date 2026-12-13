import type { Producto } from '../api/products'

interface Props {
  items: Producto[]
  onPick: (p: Producto) => void
  /** Texto pequeño a la derecha del nombre (código, stock, tipo...). */
  detail: (p: Producto) => string
}

/** Lista desplegable de productos sugeridos por el autocompletado. No se muestra si está vacía. */
export default function SuggestionList({ items, onPick, detail }: Props) {
  if (items.length === 0) return null
  return (
    <ul className="sugerencias" role="listbox">
      {items.map((p) => (
        <li key={p.codigo}>
          <button type="button" onClick={() => onPick(p)}>
            {p.nombre} · {p.marca} <small>{detail(p)}</small>
          </button>
        </li>
      ))}
    </ul>
  )
}
