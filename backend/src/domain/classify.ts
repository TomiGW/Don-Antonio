/** Código de una fila del Excel y su número de fila. */
export interface CodeRow { row: number; codigo: string }

/** Resultado de clasificar las filas: repetidas en el archivo, ya existentes en el sistema, o nuevas. */
export interface Classification {
  duplicates: { codigo: string; rows: number[] }[]
  existing: CodeRow[]
  created: CodeRow[]
}

/** Clasifica filas de una carga masiva: duplicadas en el archivo (error), existentes (warning) y nuevas. */
export function classifyRows(rows: CodeRow[], existingCodes: Set<string>): Classification {
  const byCode = new Map<string, number[]>()
  for (const r of rows) byCode.set(r.codigo, [...(byCode.get(r.codigo) ?? []), r.row])
  const dupCodes = new Set<string>()
  const duplicates: Classification['duplicates'] = []
  for (const [codigo, rs] of byCode) if (rs.length > 1) { dupCodes.add(codigo); duplicates.push({ codigo, rows: rs }) }
  const existing: CodeRow[] = [], created: CodeRow[] = []
  for (const r of rows) {
    if (dupCodes.has(r.codigo)) continue
    ;(existingCodes.has(r.codigo) ? existing : created).push(r)
  }
  return { duplicates, existing, created }
}
