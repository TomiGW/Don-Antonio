/**
 * Feature flags del frontend (por codigo, sin CI/CD por ahora).
 *
 * Para publicar una funcionalidad/pantalla cuando este lista, basta con
 * poner su flag en `true`. Las pantallas con flag en `false` no se
 * registran en las rutas ni aparecen en el menu.
 */
export const FEATURES = {
  /** Panel principal (Dashboard). */
  dashboard: true,
  /** Panel de Ventas. */
  ventas: true,
  /** Barra buscador global de la parte superior (sin implementacion aun). */
  busquedaGlobal: false,
  /** Panel de Productos + boton "+" (carga, edicion, etiquetas). */
  productos: true,
  /** Panel Calculadora de precios sugeridos. */
  calculadora: true,
} as const

export type FeatureName = keyof typeof FEATURES

export const isEnabled = (f: FeatureName): boolean => FEATURES[f]

/** Pantalla a la que se redirige "/" y rutas desconocidas. */
export const HOME_PATH = FEATURES.dashboard ? '/' : '/productos'
