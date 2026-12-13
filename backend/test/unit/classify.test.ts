import { describe, expect, it } from 'vitest'
import { classifyRows } from '../../src/domain/classify.js'

describe('classifyRows', () => {
  const rows = [
    { row: 2, codigo: 'A1' },
    { row: 3, codigo: 'B2' },
    { row: 4, codigo: 'A1' },
    { row: 5, codigo: 'C3' },
  ]

  it('marca como error los códigos repetidos dentro del archivo (todas las filas involucradas)', () => {
    const r = classifyRows(rows, new Set())
    expect(r.duplicates).toEqual([{ codigo: 'A1', rows: [2, 4] }])
  })

  it('separa filas nuevas y existentes (warning) usando el set de códigos del sistema', () => {
    const r = classifyRows([{ row: 2, codigo: 'A1' }, { row: 3, codigo: 'B2' }], new Set(['B2']))
    expect(r.existing).toEqual([{ row: 3, codigo: 'B2' }])
    expect(r.created).toEqual([{ row: 2, codigo: 'A1' }])
  })

  it('un código duplicado en el archivo no cuenta como nuevo ni existente', () => {
    const r = classifyRows(rows, new Set(['A1']))
    expect(r.created.map((x) => x.codigo)).toEqual(['B2', 'C3'])
    expect(r.existing).toEqual([])
  })
})
