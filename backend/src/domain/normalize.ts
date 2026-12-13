/** Clave de comparación (la misma que guarda la base en `name_key`/`brand_key`): sin mayúsculas, sin tildes (la ñ se conserva) y con espacios colapsados. */
export function normalizeKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/n\u0303/g, '\u0001') // protege la ñ antes de quitar diacríticos
    .replace(/N\u0303/g, '\u0001')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0001/g, 'ñ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}
