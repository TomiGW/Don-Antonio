/**
 * Abstracción mínima de base de datos: permite usar `pg` (Postgres real) o PGlite (tests sin Docker).
 * `Queryable` = algo que ejecuta SQL (la base o una transacción); `Db` agrega transacciones y cierre.
 */
export interface QueryResult<T = any> { rows: T[]; rowCount: number }

export interface Queryable {
  query<T = any>(sql: string, params?: unknown[]): Promise<QueryResult<T>>
  /** Ejecuta uno o varios statements sin parámetros (migraciones). */
  exec(sql: string): Promise<void>
}

export interface Db extends Queryable {
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>
  close(): Promise<void>
}
