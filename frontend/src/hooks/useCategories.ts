import { useCallback, useEffect, useState } from 'react'
import { createCategory, listCategories, type Categoria } from '../api/categories'

/**
 * Categorías de productos: se cargan al abrir la pantalla y se puede agregar una nueva
 * (`add` la crea en el backend, la suma a la lista y la devuelve).
 */
export function useCategories() {
  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    let cancelled = false
    listCategories()
      .then((r) => { if (!cancelled) setCategorias(r.items) })
      .catch(() => { if (!cancelled) setLoadError(true) })
    return () => { cancelled = true }
  }, [])

  const add = useCallback(async (nombre: string) => {
    const created = await createCategory(nombre)
    setCategorias((prev) => [...prev, created])
    return created
  }, [])

  return { categorias, loadError, add }
}
