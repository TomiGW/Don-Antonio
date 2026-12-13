/** Código SQLSTATE de PostgreSQL para "violación de restricción única". */
const UNIQUE_VIOLATION = '23505'

/** ¿El error vino de un UNIQUE/índice único de la base? (p. ej. nombre+marca repetidos). */
export function isUniqueViolation(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === UNIQUE_VIOLATION
}
