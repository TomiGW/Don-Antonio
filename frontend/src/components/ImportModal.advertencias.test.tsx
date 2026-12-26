import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../api/products', async (orig) => ({
  ...(await orig<typeof import('../api/products')>()),
  dryRunImport: vi.fn(),
  commitImport: vi.fn().mockResolvedValue({ batchId: 'b1', created: 0, updated: 1, stockAdded: 2 }),
  notifyProductsChanged: vi.fn(),
}))

import { commitImport, dryRunImport } from '../api/products'
import ImportModal from './ImportModal'

describe('carga por Excel con advertencias', () => {
  it('muestra las dos advertencias de una misma fila y permite confirmar', async () => {
    vi.mocked(dryRunImport).mockResolvedValue({
      batchId: 'b1', canContinue: true,
      summary: { totalRows: 1, newProducts: 0, existingProducts: 1, codesToGenerate: 0, errorRows: 0, unitsToAdd: 2 },
      errors: [], totalErrors: 0, errorsTruncated: false,
      warnings: [
        { row: 2, codigo: 'F1', code: 'EXISTING_CODE', message: 'Aviso de código existente.' },
        { row: 2, codigo: 'F1', code: 'PRICE', message: 'Aviso de precio.' },
      ],
      totalWarnings: 2, warningsTruncated: false,
    })
    const user = userEvent.setup()
    render(<ImportModal onClose={vi.fn()} />)
    await user.upload(screen.getByLabelText('Archivo Excel'), new File(['x'], 'carga.xlsx'))
    await user.click(screen.getByRole('button', { name: 'Procesar archivo' }))

    expect(await screen.findByRole('heading', { name: 'Advertencias (2)' })).toBeInTheDocument()
    expect(screen.getByText(/Aviso de código existente/)).toBeInTheDocument()
    expect(screen.getByText(/Aviso de precio/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Errores/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(commitImport).toHaveBeenCalledWith('b1')
  })
})
