import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { SVG_DEMO, ventaDemo } from '../test/ventas'

vi.mock('../api/sales', async (orig) => ({
  ...(await orig<typeof import('../api/sales')>()),
  listSales: vi.fn(), createSale: vi.fn(), previewReceipt: vi.fn(), printReceipt: vi.fn(),
}))

import { createSale, listSales, previewReceipt, printReceipt } from '../api/sales'
import Ventas from './Ventas'

const apiError = (status: number, message = 'Error') => new ApiError(status, 'ERROR', message)
const boton = (name: string) => screen.getByRole('button', { name })
const ROLLO = /colocá el rollo de factura/i

beforeEach(() => {
  vi.mocked(listSales).mockReset().mockResolvedValue({ items: [ventaDemo()], total: 1 })
  vi.mocked(previewReceipt).mockReset().mockResolvedValue({ svg: SVG_DEMO })
  vi.mocked(printReceipt).mockReset().mockResolvedValue({ id: 'V-000123', impreso: true })
  vi.mocked(createSale).mockReset()
})

/** Abre la reimpresión desde la fila del historial y espera la vista previa. */
async function abrir() {
  const user = userEvent.setup()
  render(<Ventas />)
  await user.click(await screen.findByRole('button', { name: 'Imprimir factura de V-000123' }))
  const dialogo = await screen.findByRole('dialog', { name: 'Factura V-000123' })
  await within(dialogo).findByRole('img', { name: 'Vista previa de la factura V-000123' })
  return { user, dialogo }
}

describe('reimprimir desde el historial', () => {
  it('muestra vista previa y aviso de rollo sin imprimir solo', async () => {
    const { dialogo } = await abrir()
    expect(previewReceipt).toHaveBeenCalledExactlyOnceWith('V-000123')
    expect(within(dialogo).getByText(ROLLO)).toBeInTheDocument()
    expect(printReceipt).not.toHaveBeenCalled()
    expect(createSale).not.toHaveBeenCalled()
    // El foco queda en el diálogo, no en un botón: un Enter suelto no imprime.
    expect(dialogo).toHaveFocus()
  })

  it('mientras carga la vista previa no deja imprimir', async () => {
    vi.mocked(previewReceipt).mockReturnValue(new Promise(() => {}))
    const user = userEvent.setup()
    render(<Ventas />)
    await user.click(await screen.findByRole('button', { name: 'Imprimir factura de V-000123' }))
    expect(screen.getByText('Cargando vista previa…')).toBeInTheDocument()
    expect(boton('Imprimir factura')).toBeDisabled()
    expect(boton('Cancelar')).toBeEnabled()
  })

  it.each(['Cancelar', 'Cerrar'])('%s no llama a la impresión y devuelve el foco a la fila', async (nombre) => {
    const { user, dialogo } = await abrir()
    await user.click(within(dialogo).getByRole('button', { name: nombre }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(printReceipt).not.toHaveBeenCalled()
    expect(boton('Imprimir factura de V-000123')).toHaveFocus()
  })

  it('Escape cierra sin imprimir', async () => {
    const { user } = await abrir()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(printReceipt).not.toHaveBeenCalled()
  })

  it('doble clic imprime una vez; mientras tanto no se puede cerrar; al terminar ofrece otra copia', async () => {
    let resolver!: (v: { id: string; impreso: true }) => void
    vi.mocked(printReceipt).mockReturnValue(new Promise((r) => { resolver = r }))
    const { user } = await abrir()

    await user.dblClick(boton('Imprimir factura'))
    expect(printReceipt).toHaveBeenCalledExactlyOnceWith('V-000123')
    expect(boton('Imprimiendo…')).toBeDisabled()
    expect(boton('Cancelar')).toBeDisabled()
    expect(boton('Cerrar')).toBeDisabled()
    await user.keyboard('{Escape}')
    await user.click(document.querySelector('.modal-fondo')!)
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    await act(async () => resolver({ id: 'V-000123', impreso: true }))
    expect(screen.getByRole('status')).toHaveTextContent('Factura enviada a la impresora')
    expect(screen.getByRole('status')).toHaveTextContent('rollo de etiquetas')
    expect(screen.queryByText(ROLLO)).not.toBeInTheDocument()
    expect(boton('Listo')).toHaveFocus()

    await user.click(boton('Imprimir otra copia'))
    expect(printReceipt).toHaveBeenCalledTimes(2)
  })

  it.each([
    [502, /Revisá que la impresora esté encendida.*fijate que no haya salido/],
    [429, /muchas impresiones seguidas/],
    [500, /Falla interna/],
  ])('%i: muestra el error, enfoca el botón que no reimprime y permite reintentar', async (status, texto) => {
    vi.mocked(printReceipt).mockRejectedValueOnce(apiError(status, 'Falla interna'))
    const { user } = await abrir()
    await user.click(boton('Imprimir factura'))

    expect(await screen.findByRole('alert')).toHaveTextContent(texto)
    expect(screen.getByRole('alert')).not.toHaveTextContent('La venta quedó registrada')
    const dialogo = screen.getByRole('dialog')
    expect(within(dialogo).getAllByRole('button', { name: 'Cerrar' })[1]).toHaveFocus()

    await user.click(boton('Reintentar'))
    expect(await screen.findByRole('status')).toHaveTextContent('Factura enviada')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(printReceipt).toHaveBeenCalledTimes(2)
    expect(createSale).not.toHaveBeenCalled()
  })

  it('si la vista previa falla igual deja imprimir', async () => {
    vi.mocked(previewReceipt).mockRejectedValue(apiError(500))
    const user = userEvent.setup()
    render(<Ventas />)
    await user.click(await screen.findByRole('button', { name: 'Imprimir factura de V-000123' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar la vista previa')
    await user.click(boton('Imprimir factura'))
    expect(printReceipt).toHaveBeenCalledExactlyOnceWith('V-000123')
  })

  it.each(['vista previa', 'impresión'])('404 en la %s: solo deja cerrar, recarga el historial y el foco va a "Nueva venta"', async (donde) => {
    vi.mocked(listSales).mockResolvedValueOnce({ items: [ventaDemo()], total: 1 }).mockResolvedValue({ items: [], total: 0 })
    if (donde === 'vista previa') vi.mocked(previewReceipt).mockRejectedValue(apiError(404))
    else vi.mocked(printReceipt).mockRejectedValue(apiError(404))
    const user = userEvent.setup()
    render(<Ventas />)
    await user.click(await screen.findByRole('button', { name: 'Imprimir factura de V-000123' }))
    if (donde === 'impresión') {
      await screen.findByRole('img', { name: /Vista previa/ })
      await user.click(boton('Imprimir factura'))
    }

    expect(await screen.findByRole('alert')).toHaveTextContent('La venta V-000123 ya no existe')
    expect(screen.queryByRole('button', { name: /^(Imprimir factura|Reintentar)$/ })).not.toBeInTheDocument()
    await waitFor(() => expect(listSales).toHaveBeenCalledTimes(2))
    const cerrar = within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Cerrar' })
    expect(cerrar[1]).toHaveFocus()
    await user.click(cerrar[1]!)
    expect(boton('Nueva venta')).toHaveFocus()
  })
})
