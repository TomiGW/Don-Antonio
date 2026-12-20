import { describe, expect, it } from 'vitest'
import { validateProductInput, missingMsg, invalidMsg } from '../../src/domain/validation.js'
import { SEED_INDEX } from '../helpers/categories.js'

const unitario = {
  nombre: 'Queso cremoso', marca: 'La Serenísima', categoria: 'Lacteos', tipo: 'unitario',
  precio: 1500.5, precio_costo: 900, cantidad: 10,
}
const pesable = {
  nombre: 'Jamón cocido', marca: 'Paladini', categoria: 'Fiambres', tipo: 'pesable',
  precio_100g: 800, precio_250g: 1900, precio_costo: 5000, cantidad: 3,
}
const validate = (raw: Record<string, unknown>, opts?: { requireCode?: boolean }) => validateProductInput(raw, SEED_INDEX, opts)
const fields = (r: ReturnType<typeof validateProductInput>) => (r.ok ? [] : r.errors.map((e) => e.field))

describe('validateProductInput', () => {
  it('acepta un unitario válido y normaliza precios a 2 decimales', () => {
    const r = validate(unitario)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value).toMatchObject({ nombre: 'Queso cremoso', tipo: 'unitario', precio: '1500.50', precio_costo: '900.00', cantidad: 10, es_oferta: false })
      expect(r.value.precio_100g).toBeNull()
    }
  })

  it('acepta un pesable válido con sus dos precios', () => {
    const r = validate(pesable)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toMatchObject({ precio: null, precio_100g: '800.00', precio_250g: '1900.00' })
  })

  it('usa los mensajes exactos del documento', () => {
    expect(missingMsg('nombre')).toBe("Falta cargar el siguiente dato: 'nombre'.")
    expect(invalidMsg('precio')).toBe("El valor cargado en 'precio' es incorrecto.")
    const r = validate({ ...unitario, nombre: undefined, precio: -1 })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.errors).toContainEqual({ field: 'nombre', code: 'MISSING', message: missingMsg('nombre') })
      expect(r.errors).toContainEqual({ field: 'precio', code: 'INVALID', message: invalidMsg('precio') })
    }
  })

  it.each(['nombre', 'marca', 'categoria', 'tipo', 'cantidad'])('exige %s', (f) => {
    expect(fields(validate({ ...unitario, [f]: undefined }))).toEqual([f])
    expect(fields(validate({ ...unitario, [f]: '   ' }))).toEqual([f])
  })

  describe('precio_costo opcional', () => {
    const cost = (v: unknown) => validate({ ...unitario, precio_costo: v })
    it.each([undefined, null, '', '   '])('vacío (%j) es válido y queda sin costo', (v) => {
      const r = cost(v)
      expect(r.ok).toBe(true)
      if (r.ok) expect(r.value.precio_costo ?? null).toBeNull()
    })
    it('sin la clave precio_costo también es válido (unitario y pesable)', () => {
      const { precio_costo: _a, ...u } = unitario
      const { precio_costo: _b, ...p } = pesable
      expect(validate(u).ok).toBe(true)
      expect(validate(p).ok).toBe(true)
    })
    it.each(['-', ' - ', '\t-\t'])('un guion (%j) es válido y queda sin costo (NULL)', (v) => {
      const r = cost(v)
      expect(r.ok).toBe(true)
      if (r.ok) expect(r.value.precio_costo ?? null).toBeNull()
    })
    it('el cero es un costo válido y NO es lo mismo que sin costo', () => {
      const r = cost(0)
      expect(r.ok && r.value.precio_costo).toBe('0.00')
    })
    it('un número válido se normaliza a 2 decimales (también en texto)', () => {
      expect(cost(12.5).ok && (cost(12.5) as any).value.precio_costo).toBe('12.50')
      expect((cost('900') as any).value.precio_costo).toBe('900.00')
    })
    it.each([-1, -0.01, 'abc', '--', '-5', '12abc', 'NaN', 'Infinity', {}, [], true, 1e15])('inválido (%j) => error INVALID de precio_costo', (v) => {
      const r = cost(v)
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.errors).toEqual([{ field: 'precio_costo', code: 'INVALID', message: invalidMsg('precio_costo') }])
    })
    it('un costo inválido no tapa otros errores y no genera MISSING', () => {
      expect(fields(validate({ ...unitario, nombre: undefined, precio_costo: 'x' }))).toEqual(['nombre', 'precio_costo'])
    })
  })

  it('la categoría tiene que existir; se compara sin tildes ni mayúsculas y se guarda con su nombre oficial', () => {
    expect(fields(validate({ ...unitario, categoria: 'Ferretería' }))).toEqual(['categoria'])
    const r = validate({ ...unitario, categoria: ' LÁCTEOS ' })
    expect(r.ok && r.value).toMatchObject({ categoria: 'Lacteos', categoria_id: 2, tipo: 'unitario' })
  })

  it('tipo solo admite pesable o unitario (sin importar mayúsculas)', () => {
    expect(fields(validate({ ...unitario, tipo: 'granel' }))).toEqual(['tipo'])
    const r = validate({ ...unitario, tipo: ' Unitario ' })
    expect(r.ok && r.value.tipo).toBe('unitario')
  })

  it('el tipo se combina con cualquier categoría', () => {
    for (const categoria of ['Fiambres', 'Lacteos', 'Pastas', 'Conservar', 'Bebidas', 'Veganos']) {
      const u = validate({ ...unitario, categoria })
      expect(u.ok && u.value).toMatchObject({ categoria, tipo: 'unitario', precio: '1500.50' })
      // pesable por kilo en las categorías sin tramos (acá todas menos Fiambres)
      const p = validate({ ...unitario, categoria, tipo: 'pesable' })
      expect(categoria === 'Fiambres' ? fields(p) : []).toEqual(categoria === 'Fiambres' ? ['precio', 'precio_100g', 'precio_250g'] : [])
      if (categoria !== 'Fiambres') expect(p.ok && p.value).toMatchObject({ tipo: 'pesable', precio: '1500.50', precio_100g: null })
    }
  })

  it('descripción: opcional, recortada y con las mismas reglas que los demás textos', () => {
    expect((validate(unitario).ok && (validate(unitario) as any).value.descripcion)).toBeNull()
    const r = validate({ ...unitario, descripcion: '  Cremoso, 300 g ' })
    expect(r.ok && r.value.descripcion).toBe('Cremoso, 300 g')
    for (const bad of ['a\u0000b', 'x'.repeat(501)]) {
      expect(fields(validate({ ...unitario, descripcion: bad }))).toEqual(['descripcion'])
    }
  })

  it('unitario exige precio y no admite precios por peso', () => {
    expect(fields(validate({ ...unitario, precio: undefined }))).toEqual(['precio'])
    expect(fields(validate({ ...unitario, precio_100g: 10 }))).toEqual(['precio_100g'])
  })

  it('pesable sin tramos (no Fiambres): exige "precio" (por kilo) y no admite precios por 100/250 g', () => {
    const kilo = { ...unitario, tipo: 'pesable' }
    expect(validate(kilo).ok).toBe(true)
    expect(fields(validate({ ...kilo, precio: undefined }))).toEqual(['precio'])
    expect(fields(validate({ ...kilo, precio_100g: 10 }))).toEqual(['precio_100g'])
  })

  it('un fiambre unitario usa "precio"; un fiambre pesable usa los precios por tramos', () => {
    expect(validate({ ...unitario, categoria: 'Fiambres' }).ok).toBe(true)
    expect(fields(validate({ ...pesable, tipo: 'unitario' }))).toEqual(['precio', 'precio_100g', 'precio_250g'])
  })

  it('pesable de Fiambres exige precio_100g y precio_250g y no admite precio unitario', () => {
    expect(fields(validate({ ...pesable, precio_100g: undefined }))).toEqual(['precio_100g'])
    expect(fields(validate({ ...pesable, precio_250g: undefined }))).toEqual(['precio_250g'])
    expect(fields(validate({ ...pesable, precio: 5 }))).toEqual(['precio'])
  })

  it.each([-1, 'abc', 1.234, NaN, Infinity, 1e12, '1,2,3'])('rechaza precio inválido %s', (bad) => {
    expect(fields(validate({ ...unitario, precio: bad }))).toEqual(['precio'])
  })

  it('acepta precios como texto con coma decimal (Excel/AR)', () => {
    const r = validate({ ...unitario, precio: '1500,5' })
    expect(r.ok && r.value.precio).toBe('1500.50')
  })

  it('cantidad: natural con 0 incluido, también en pesables', () => {
    for (const q of [0, 1, 25, '7']) expect(validate({ ...pesable, cantidad: q }).ok).toBe(true)
    for (const q of [-1, 1.5, 'x', '1e3', 2_000_000_000]) {
      expect(fields(validate({ ...pesable, cantidad: q }))).toEqual(['cantidad'])
    }
  })

  it('código: opcional por defecto, normalizado a mayúsculas y con formato seguro', () => {
    const r = validate({ ...unitario, codigo: ' ab-12.x ' })
    expect(r.ok && r.value.codigo).toBe('AB-12.X')
    expect(validate(unitario).ok).toBe(true)
    for (const bad of ["a'; DROP TABLE products;--", 'con espacio', 'x'.repeat(33), '../etc']) {
      expect(fields(validate({ ...unitario, codigo: bad }))).toEqual(['codigo'])
    }
  })

  it('código obligatorio cuando se pide (carga masiva)', () => {
    expect(fields(validate(unitario, { requireCode: true }))).toEqual(['codigo'])
  })

  it('es_oferta acepta booleanos y si/no de Excel', () => {
    for (const [v, e] of [[true, true], ['si', true], ['SÍ', true], ['no', false], [false, false], [undefined, false]] as const) {
      const r = validate({ ...unitario, es_oferta: v })
      expect(r.ok && r.value.es_oferta).toBe(e)
    }
    expect(fields(validate({ ...unitario, es_oferta: 'quizás' }))).toEqual(['es_oferta'])
  })

  it('textos: recorta, limita largo y rechaza caracteres de control', () => {
    const r = validate({ ...unitario, nombre: '  Queso  ' })
    expect(r.ok && r.value.nombre).toBe('Queso')
    for (const bad of ['a\u0000b', 'x'.repeat(121)]) {
      expect(fields(validate({ ...unitario, nombre: bad }))).toEqual(['nombre'])
    }
  })

  it('textos que empiezan con = + - @ son válidos y se conservan idénticos (son datos, no fórmulas)', () => {
    for (const ok of ['=HYPERLINK("http://x")', '+cmd|calc', '@SUM(A1)', '-5% Oferta', '+Queso', "x'); DROP TABLE products;--"]) {
      const r = validate({ ...unitario, nombre: ok, marca: ok, descripcion: ok, distribuidor: ok })
      expect(r.ok, ok).toBe(true)
      if (r.ok) expect([r.value.nombre, r.value.marca, r.value.descripcion, r.value.distribuidor]).toEqual([ok, ok, ok, ok])
    }
  })

  it('distribuidor es opcional y se valida como texto', () => {
    expect(validate({ ...unitario, distribuidor: 'Distribuidora Sur' }).ok).toBe(true)
    expect(fields(validate({ ...unitario, distribuidor: 'a\u0007b' }))).toEqual(['distribuidor'])
  })

  it('acumula todos los errores en orden estable', () => {
    expect(fields(validate({}))).toEqual(['nombre', 'marca', 'categoria', 'tipo', 'cantidad'])
  })
})
