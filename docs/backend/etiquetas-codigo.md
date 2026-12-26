# Etiquetas e impresión — código

Requisitos y fórmula de precios: [`../etiquetas.md`](../etiquetas.md). Endpoints: [`../api.md`](../api.md#etiquetas-labels).

## `modules/labels/routes.ts`
Dos rutas con el mismo cuerpo (`labelBody`: `codigo?`, `nombre?`, `peso_g?`, al menos uno). `POST /labels` tiene un límite propio de 30/min para no saturar la impresora.

## `modules/labels/service.ts`
| Función | Qué hace |
|---|---|
| `findProduct(db, req)` | Busca por código; si no viene, por nombre exacto normalizado. Nombre repetido → 422 `AMBIGUOUS_PRODUCT`; inexistente → 404. |
| `priceFor(producto, req)` | Unitario: precio fijo. Pesable: exige `peso_g` y que esté entre 100 g y 50 kg (400 con el rango en el mensaje); calcula con `calcLabelPrice`. |
| `labelData(...)` | Datos que se dibujan (los mismos para imprimir y previsualizar). |
| `pricesDto(price)` | `{precio, precio_kg}` en pesos para la respuesta. |
| `previewLabel(db, req, now?)` | Calcula y devuelve el SVG de vista previa, sin imprimir ni guardar nada. Un pesable sin peso devuelve solo el producto. |
| `printLabel(db, printer, actor, req, log, now?)` | Calcula, genera los comandos TSPL y los envía a la impresora. Si falla: loguea el detalle y responde 502 `PRINTER_ERROR` con un mensaje amigable. Si imprime, audita `label.print`. |
`now` se inyecta para poder probar con una fecha fija.

## `printing/tspl.ts` — contenido de la etiqueta
La etiqueta mide **54 × 43 mm** (432 × 344 puntos a 203 dpi). Este archivo tiene un **único diseño** (`layoutLabel`) que usan tanto la impresión como la vista previa, así lo que se ve es lo que se imprime.
- `layoutLabel(datos)`: arma la lista de textos con su posición: nombre (hasta 2 líneas), marca, peso (pesables), precio total (fuente grande), precio por kg (pesables), fecha y hora, código. Reparte el alto sobrante entre las separaciones y centra verticalmente.
- `buildLabelTspl(datos)`: convierte el diseño en comandos TSPL (`SIZE`, `GAP`, `TEXT`, `PRINT`...) codificados en latin1 (CP1252: acentos y ñ).
- `renderLabelSvg(datos)`: el mismo diseño como imagen SVG para la pantalla. Es aproximada: la impresora usa sus propias fuentes (`FONT_DOTS` da el tamaño de cada una).
- `sanitize(texto)`: deja solo caracteres imprimibles (reemplaza comillas y barras invertidas, quita controles) → **evita inyectar comandos TSPL** desde un nombre de producto.
- Formato: `formatMoney` (`$ 1.234,50`), `formatWeight` (`750 g` / `1,5 kg`), `formatDateTime` (hora de Buenos Aires), `wrapName` (parte el nombre en 2 líneas con `...`).
- Para ajustar posiciones o tamaños: constantes `LEFT`, `NAME_COLS`, `MARGIN_MIN`, `MAX_EXTRA_GAP` y las separaciones dentro de `layoutLabel`.

## `printing/receipt.ts` — comprobante de venta
`layoutReceipt` arma la lista de textos y separadores (alto según la venta); `buildReceiptTspl` y `renderReceiptSvg` la usan, con los helpers `textCommand`, `svgText` y `svgPage` de `tspl.ts`. Lo llama `modules/sales/service.ts` (`previewReceipt`, `printReceipt`); el envío a la impresora con su 502 está en `modules/common/print.ts` (`sendToPrinter`), igual que en las etiquetas.

## `printing/printer.ts` — enviar a la impresora
Interfaz `Printer { print(Buffer) }` con tres implementaciones, elegidas por `createPrinter(config)` según `PRINTER_DRIVER`:
| Clase | Uso |
|---|---|
| `WindowsSpoolerPrinter` | **La que se usa en el local.** Escribe los bytes a un archivo temporal y ejecuta PowerShell, que los manda al spooler de Windows en modo **RAW** (`winspool.drv`) para que el driver no los modifique. El nombre de la impresora y el archivo viajan por variables de entorno (nunca se pegan en el script). Tiene timeout. |
| `TcpPrinter` | Impresoras de red: envía los bytes por TCP al puerto 9100. |
| `NullPrinter` | No imprime (desarrollo y pruebas). |
`PrinterError` es el error propio; el service nunca muestra su detalle al usuario.
