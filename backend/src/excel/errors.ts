/** Errores del lector de Excel; `code` es estable y se traduce a una respuesta HTTP en `modules/imports/service.ts`. */
export type ExcelErrorCode =
  | 'NOT_XLSX' | 'TOO_LARGE_UNCOMPRESSED' | 'MISSING_COLUMN' | 'EMPTY_FILE' | 'TOO_MANY_ROWS' | 'PARSE_FAILED'

export class ExcelError extends Error {
  constructor(public code: ExcelErrorCode, message: string) { super(message) }
}
