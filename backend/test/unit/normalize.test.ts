import { describe, expect, it } from 'vitest'
import { normalizeKey } from '../../src/domain/normalize.js'

describe('normalizeKey', () => {
  it('ignora mayúsculas, tildes y espacios repetidos', () => {
    expect(normalizeKey('  Jamón   Cocido ')).toBe('jamon cocido')
    expect(normalizeKey('JAMON COCIDO')).toBe(normalizeKey('jamón cocido'))
  })
  it('conserva la ñ semánticamente distinta de n', () => {
    expect(normalizeKey('Año')).not.toBe(normalizeKey('Ano'))
  })
})
