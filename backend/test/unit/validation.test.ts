import { describe, expect, it } from 'vitest'
import { validateProductInput, missingMsg, invalidMsg } from '../../src/domain/validation.js'

const unitario = {
  nombre: 'Queso cremoso', marca: 'La Serenísima', tipo: 'unitario',
  precio: 1500.5, precio_costo: 900, cantidad: 10,
}
const pesable = {
  nombre: 'Jamón cocido', marca: 'Paladini', tipo: 'pesable',
  precio_100g: 800, precio_250g: 1900, precio_costo: 5000, cantidad: 3,
}
const fields = (r: ReturnType<typeof validateProductInput>) => (r.ok ? [] : r.errors.map((e) => e.field))

describe('validateProductInput', () => {
  it('acepta un unitario válido y normaliza precios a 2 decimales', () => {
    const r = validateProductInput(unitario)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value).toMatchObject({ nombre: 'Queso cremoso', tipo: 'unitario', precio: '1500.50', precio_costo: '900.00', cantidad: 10, es_oferta: false })
      expect(r.value.precio_100g).toBeNull()
    }
  })

  it('acepta un pesable válido con sus dos precios', () => {
    const r = validateProductInput(pesable)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toMatchObject({ precio: null, precio_100g: '800.00', precio_250g: '1900.00' })
  })

  it('usa los mensajes exactos del documento', () => {
    expect(missingMsg('nombre')).toBe("Falta cargar el siguiente dato: 'nombre'.")
    expect(invalidMsg('precio')).toBe("El valor cargado en 'precio' es incorrecto.")
    const r = validateProductInput({ ...unitario, nombre: undefined, precio: -1 })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.errors).toContainEqual({ field: 'nombre', code: 'MISSING', message: missingMsg('nombre') })
      expect(r.errors).toContainEqual({ field: 'precio', code: 'INVALID', message: invalidMsg('precio') })
    }
  })

  it.each(['nombre', 'marca', 'tipo', 'precio_costo', 'cantidad'])('exige %s', (f) => {
    expect(fields(validateProductInput({ ...unitario, [f]: undefined }))).toEqual([f])
    expect(fields(validateProductInput({ ...unitario, [f]: '   ' }))).toEqual([f])
  })

  it('tipo solo admite pesable o unitario', () => {
    expect(fields(validateProductInput({ ...unitario, tipo: 'granel' }))).toEqual(['tipo'])
  })

  it('unitario exige precio y no admite precios por peso', () => {
    expect(fields(validateProductInput({ ...unitario, precio: undefined }))).toEqual(['precio'])
    expect(fields(validateProductInput({ ...unitario, precio_100g: 10 }))).toEqual(['precio_100g'])
  })

  it('pesable exige precio_100g y precio_250g y no admite precio unitario', () => {
    expect(fields(validateProductInput({ ...pesable, precio_100g: undefined }))).toEqual(['precio_100g'])
    expect(fields(validateProductInput({ ...pesable, precio_250g: undefined }))).toEqual(['precio_250g'])
    expect(fields(validateProductInput({ ...pesable, precio: 5 }))).toEqual(['precio'])
  })

  it.each([-1, 'abc', 1.234, NaN, Infinity, 1e12, '1,2,3'])('rechaza precio inválido %s', (bad) => {
    expect(fields(validateProductInput({ ...unitario, precio: bad }))).toEqual(['precio'])
  })

  it('acepta precios como texto con coma decimal (Excel/AR)', () => {
    const r = validateProductInput({ ...unitario, precio: '1500,5' })
    expect(r.ok && r.value.precio).toBe('1500.50')
  })

  it('cantidad: natural con 0 incluido, también en pesables', () => {
    for (const q of [0, 1, 25, '7']) expect(validateProductInput({ ...pesable, cantidad: q }).ok).toBe(true)
    for (const q of [-1, 1.5, 'x', '1e3', 2_000_000_000]) {
      expect(fields(validateProductInput({ ...pesable, cantidad: q }))).toEqual(['cantidad'])
    }
  })

  it('código: opcional por defecto, normalizado a mayúsculas y con formato seguro', () => {
    const r = validateProductInput({ ...unitario, codigo: ' ab-12.x ' })
    expect(r.ok && r.value.codigo).toBe('AB-12.X')
    expect(validateProductInput(unitario).ok).toBe(true)
    for (const bad of ["a'; DROP TABLE products;--", 'con espacio', 'x'.repeat(33), '../etc']) {
      expect(fields(validateProductInput({ ...unitario, codigo: bad }))).toEqual(['codigo'])
    }
  })

  it('código obligatorio cuando se pide (carga masiva)', () => {
    expect(fields(validateProductInput(unitario, { requireCode: true }))).toEqual(['codigo'])
  })

  it('es_oferta acepta booleanos y si/no de Excel', () => {
    for (const [v, e] of [[true, true], ['si', true], ['SÍ', true], ['no', false], [false, false], [undefined, false]] as const) {
      const r = validateProductInput({ ...unitario, es_oferta: v })
      expect(r.ok && r.value.es_oferta).toBe(e)
    }
    expect(fields(validateProductInput({ ...unitario, es_oferta: 'quizás' }))).toEqual(['es_oferta'])
  })

  it('textos: recorta, limita largo y rechaza fórmulas y caracteres de control', () => {
    const r = validateProductInput({ ...unitario, nombre: '  Queso  ' })
    expect(r.ok && r.value.nombre).toBe('Queso')
    for (const bad of ['=HYPERLINK("http://x")', '+cmd|calc', '@SUM(A1)', '-2+3', 'a\u0000b', 'x'.repeat(121)]) {
      expect(fields(validateProductInput({ ...unitario, nombre: bad }))).toEqual(['nombre'])
    }
  })

  it('distribuidor es opcional y se valida como texto', () => {
    expect(validateProductInput({ ...unitario, distribuidor: 'Distribuidora Sur' }).ok).toBe(true)
    expect(fields(validateProductInput({ ...unitario, distribuidor: '=1+1' }))).toEqual(['distribuidor'])
  })

  it('acumula todos los errores en orden estable', () => {
    expect(fields(validateProductInput({}))).toEqual(['nombre', 'marca', 'tipo', 'precio_costo', 'cantidad'])
  })
})
