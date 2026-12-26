import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { producto } from '../test/fixtures'
import { formatMoney } from '../utils/format'

vi.mock('../api/products', async (orig) => ({
  ...(await orig<typeof import('../api/products')>()),
  listProducts: vi.fn(),
  suggestProducts: vi.fn().mockResolvedValue({ items: [] }),
}))
vi.mock('../api/categories', () => ({
  listCategories: vi.fn().mockResolvedValue({ items: [{ id: 1, nombre: 'Fiambres', tramos: true }] }),
  createCategory: vi.fn(),
}))

import { listProducts } from '../api/products'
import Productos from './Productos'

const fiambre = producto({ nombre: 'Jamón cocido', categoria: 'Fiambres', tipo: 'pesable', precio: null, precio_100g: 800, precio_250g: 760 })
/** `formatMoney` usa espacios de no separación; el DOM los normaliza a espacios comunes. */
const plano = (s: string) => s.replace(/\s+/g, ' ')

describe('precios de fiambres pesables (ambos por 100 gr)', () => {
  beforeEach(() => { vi.mocked(listProducts).mockReset().mockResolvedValue({ items: [fiambre], total: 1 }) })

  it('la lista muestra los dos precios por 100 gr y desde qué peso aplica el segundo', async () => {
    render(<Productos />)
    const esperado = plano(`${formatMoney(800)} / 100 gr · ${formatMoney(760)} / 100 gr desde 250 gr`)
    expect(await screen.findByText((_, el) => el?.children.length === 0 && plano(el.textContent ?? '') === esperado)).toBeInTheDocument()
  })

  it('el formulario de edición rotula el segundo precio como precio por 100 gr desde 250 gr', async () => {
    const user = userEvent.setup()
    render(<Productos />)
    await user.click(await screen.findByRole('button', { name: /editar/i }))
    expect(await screen.findByLabelText('Precio de venta por 100 gr', { selector: 'input' })).toHaveValue('800')
    expect(screen.getByLabelText('Precio por 100 gr (desde 250 gr)', { selector: 'input' })).toHaveValue('760')
    expect(screen.queryByLabelText('Precio de venta por 250 gr')).not.toBeInTheDocument()
  })
})
