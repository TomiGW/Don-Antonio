import { AppError } from '../../errors.js'
import { PrinterError, type Printer } from '../../printing/printer.js'

/**
 * Envía un trabajo a la impresora. Si falla, el detalle va solo al log y la API responde 502 `PRINTER_ERROR`
 * con `userMessage`.
 */
export async function sendToPrinter(
  printer: Printer, data: Buffer, log: { error: (o: object, m: string) => void }, logMessage: string, userMessage: string,
) {
  try {
    await printer.print(data)
  } catch (e) {
    log.error({ err: e instanceof PrinterError ? e.message : e }, logMessage)
    throw new AppError(502, 'PRINTER_ERROR', userMessage)
  }
}
