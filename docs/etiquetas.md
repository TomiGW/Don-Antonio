# Etiquetas de precio

> Requisitos y fórmula. Explicación del código: [`backend/etiquetas-codigo.md`](backend/etiquetas-codigo.md) y [`frontend.md`](frontend.md) (`LabelModal`).

Generación e impresión de etiquetas de precio en la impresora térmica **SCH-370B** (conexión USB, spooler de Windows).
Por ahora toda la app corre en la PC del local; la migración a la nube queda para después (ahí hará falta un agente local o un driver `tcp`).

## Frontend
Botón "+" → **Generar una nueva etiqueta** (pop up). Campos editables: código (opcional), nombre del producto (autocompletado) y peso.
- **Unitario**: el precio se completa solo y no se puede modificar; no hay campo de peso.
- **Pesable**: se indica el peso en gramos (mín. 100 g, máx. 50 kg) y se muestra el valor de venta y el precio por kg calculados por el backend.

## Backend (`/api/v1`, requiere JWT)
| Ruta | Descripción |
|---|---|
| `POST /labels/preview` `{codigo?, nombre?, peso_g?}` | Calcula precio (y precio/kg) sin imprimir |
| `POST /labels` mismo body | Calcula, genera TSPL e imprime. Máx. 30/min. 502 `PRINTER_ERROR` si la impresora falla |

Debe venir `codigo` o `nombre` (por nombre exacto sin tildes/mayúsculas; si hay más de uno → 422 `AMBIGUOUS_PRODUCT`).

### Cálculo (pesables)
Pesable que **no** es de Fiambres: `precio` es el precio por kilo ⇒ valor = `precio × peso / 1000` y precio por kg = `precio`.

Pesable de Fiambres (por tramos; los dos precios son por cada 100 g):
- peso < 250 g → `precio_100g / 100 × peso`
- peso ≥ 250 g → `precio_250g / 100 × peso` (precio con descuento)
- precio por kg = `precio_100g × 10` o `precio_250g × 10` según el tramo aplicado.
Todo en centavos enteros, redondeado al centavo.

### Contenido de la etiqueta (54 × 43 mm)
Nombre (hasta 2 líneas) · peso (solo pesables) · precio total · precio por kg (solo pesables) · fecha y hora (America/Argentina/Buenos_Aires) · código.

### Impresora (TSPL)
`SIZE 54 mm,43 mm` · `GAP 5 mm,0 mm` · `SPEED 5` · `DENSITY 7` · `CODEPAGE 1252` (acentos y ñ; el buffer se envía en latin1).
El texto se sanitiza (sin comillas, barras ni caracteres de control) para evitar inyección de comandos TSPL.

Variables de entorno: `PRINTER_DRIVER` (`windows` por defecto en Windows, `tcp`, `none`), `PRINTER_NAME` (`SCH-370B`), `PRINTER_HOST`/`PRINTER_PORT` (driver `tcp`), `PRINTER_TIMEOUT_MS`.
El driver `windows` envía los bytes en modo RAW al spooler (`winspool.drv` vía PowerShell), así que el nombre debe coincidir con el de la impresora instalada en Windows.

## Pendiente
- Ajustar posiciones/tamaños de fuente al probar con la impresora real (constantes en `backend/src/printing/tspl.ts`).
- Facturación fiscal (ARCA). El comprobante actual es interno y no válido como factura.

## Vista previa
El pop up muestra la etiqueta apenas se elige un producto (unitario) o se indica un peso válido (pesable). `POST /labels/preview` devuelve además `svg`:
un SVG de 54 × 43 mm armado al vuelo con **el mismo layout** que la impresión (`layoutLabel` en `backend/src/printing/tspl.ts`; el TSPL y el SVG salen de la misma lista de elementos, así que no se desfasan).
- **No se guarda nada**: el SVG viaja en la respuesta, el frontend lo muestra en un `<img>` con data URI en memoria (no ejecuta scripts) y no se escribe en disco ni en la base. Tampoco se audita ni se imprime.
- Es **aproximada**: cada texto se ajusta al ancho de la fuente interna de la impresora, pero el trazo real lo hace la impresora. Conviene comparar una etiqueta impresa contra la pantalla al calibrar.
- Pesable sin peso → `svg: null` (el pop up pide el peso).
- El texto del SVG se escapa como XML (un nombre con `<script>` no inyecta nada).

## Comprobante de venta
La misma impresora imprime el comprobante interno de cada venta (**no es una factura fiscal**), con **otro rollo**: térmico continuo de 57 mm. Antes de imprimir hay que cambiar el rollo; el sistema lo avisa en ambos pop ups.

- Layout único para TSPL y vista previa en `backend/src/printing/receipt.ts` (`layoutReceipt`); área útil `x` de 16 a 432 puntos; margen final de 120 puntos (~15 mm) antes del corte.
- El alto se calcula según la venta: `SIZE 57 mm,<alto> mm` · `GAP 0 mm,0 mm` · `SPEED 5` · `DENSITY 7` · `DIRECTION 1,0` · `REFERENCE 0,0` · `SET TEAR ON` · `CODEPAGE 1252`.
- Endpoints: [`api.md`](api.md#ventas-sales).
