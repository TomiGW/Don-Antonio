# Referencia de la API

Base: `/api/v1`. Todas las rutas **requieren sesión** (`Authorization: Bearer <accessToken>`) salvo `login`, `refresh`, `logout` y `GET /health`. Cuerpos y respuestas en JSON (salvo la subida del Excel y la plantilla).

Quién implementa cada ruta: auth → [`modules/auth/routes.ts`](../backend/src/modules/auth/routes.ts) · productos → [`modules/products`](../backend/src/modules/products) · carga masiva → [`modules/imports`](../backend/src/modules/imports) · etiquetas → [`modules/labels`](../backend/src/modules/labels).

## Formato de errores
```json
{ "error": { "code": "VALIDATION", "message": "Falta cargar el siguiente dato: 'nombre'.",
             "details": [ { "field": "nombre", "code": "MISSING", "message": "..." } ] } }
```
`details` solo aparece en errores de validación. Los mensajes de validación son siempre uno de:
- `Falta cargar el siguiente dato: 'campo'.`
- `El valor cargado en 'campo' es incorrecto.`

| HTTP | `code` | Cuándo |
|---|---|---|
| 400 | `VALIDATION` | Falta un dato, un valor es inválido, o hay campos de más. |
| 400 | `BAD_REQUEST` | Solicitud mal formada (genérico). |
| 401 | `UNAUTHORIZED` | Falta el token, es inválido o venció. |
| 401 | `INVALID_CREDENTIALS` | Usuario o contraseña incorrectos. |
| 404 | `NOT_FOUND` | Producto, lote o ruta inexistente. |
| 409 | `DUPLICATE_PRODUCT` | Ya existe otro producto activo con ese nombre+marca. |
| 409 | `DATA_CHANGED` | Al confirmar una carga masiva, los datos cambiaron de forma conflictiva. |
| 409 | `ALREADY_COMMITTED` / `BATCH_CANCELLED` / `BATCH_NOT_PENDING` | El lote ya no está pendiente. |
| 410 | `BATCH_EXPIRED` | El lote venció (30 min). |
| 413 | `PAYLOAD_TOO_LARGE` | Archivo o cuerpo demasiado grande. |
| 415 | `UNSUPPORTED_FILE` | El archivo no es un `.xlsx` válido. |
| 422 | `AMBIGUOUS_PRODUCT` | Hay varios productos con ese nombre (etiquetas). |
| 422 | `INSUFFICIENT_STOCK` | Una venta pide más unidades de un unitario que las disponibles (no se guarda nada). |
| 422 | `MISSING_COLUMN`, `EMPTY_FILE`, `TOO_MANY_ROWS`, `TOO_LARGE_UNCOMPRESSED`, `PARSE_FAILED` | Problemas del archivo Excel (ver [carga masiva](backend/carga-masiva.md)). |
| 429 | `RATE_LIMITED` | Demasiadas solicitudes. |
| 502 | `PRINTER_ERROR` | No se pudo imprimir la etiqueta o el comprobante de venta. |
| 500 | `INTERNAL` | Error no esperado (el detalle va solo al log del servidor). |

## Límites
| Qué | Valor | Variable |
|---|---|---|
| Solicitudes por minuto y por IP | 600 | `RATE_LIMIT_MAX` |
| Intentos de login por minuto | 5 | `LOGIN_RATE_LIMIT_MAX` |
| Etiquetas por minuto | 30 | — |
| Comprobantes impresos por minuto | 30 | — |
| Filas por Excel | 5.000 | `IMPORT_MAX_ROWS` |
| Tamaño del Excel | 2 MB | `IMPORT_MAX_FILE_BYTES` |
| Cuerpo JSON | 256 KB | — |

---

## Sesión (`/auth`)

| Ruta | Descripción |
|---|---|
| `POST /auth/login` `{username, password}` | Devuelve `{accessToken, expiresIn}` y fija la cookie del refresh token. |
| `POST /auth/refresh` | Con la cookie, devuelve un access token nuevo y renueva la cookie. 401 si no hay cookie válida. |
| `POST /auth/logout` | Borra la cookie. 204. |
| `GET /auth/me` | `{username}` del token. |

## Categorías

| Ruta | Descripción |
|---|---|
| `GET /categories` | Lista de categorías en orden de creación: `{items: [{id, nombre, tramos}]}`. `tramos: true` significa que los productos **pesables** de esa categoría se cobran por tramos: precio cada 100 g, con un precio menor desde 250 g (hoy solo *Fiambres*); en las demás, el precio de un pesable es por kilo. |
| `POST /categories` `{nombre}` | Crea una categoría nueva (201 con `{id, nombre, tramos: false}`: sus pesables se cobran por kilo). El nombre es texto de hasta 40 caracteres, sin caracteres de control (puede empezar con `= + - @`: se trata siempre como texto). 409 `DUPLICATE_CATEGORY` si ya existe (se compara sin tildes ni mayúsculas). La categoría queda disponible al instante para cargar productos y en la planilla de carga masiva. |

## Productos

El objeto producto de las respuestas: `{codigo, nombre, marca, descripcion, categoria, tipo, precio, precio_100g, precio_250g, precio_costo, stock, es_oferta, peso_pieza_kg, merma_pct, margen_kg_pct, margen_menor_250_pct, margen_desde_250_pct}` (precios `null` cuando no aplican). `categoria` es el nombre de la categoría (`null` solo en productos viejos que todavía no tienen una) y `tipo` (`pesable` / `unitario`) **se elige al cargar** y se combina con cualquier categoría. Precios: un unitario usa `precio` (por unidad); un pesable de *Fiambres* usa `precio_100g` + `precio_250g` (ambos por cada 100 g; el segundo se aplica desde 250 g); un pesable de cualquier otra categoría usa `precio` como **precio por kilo**. Los que no corresponden se rechazan. Ver [`modelo-de-datos.md`](modelo-de-datos.md).

`precio_costo` es por unidad en un unitario y **por pieza completa** en un pesable. Datos de pieza (opcionales, `null` si no hay): `peso_pieza_kg` (> 0, hasta 3 decimales), `merma_pct` (0 a 99,99) y los recargos `margen_kg_pct`, `margen_menor_250_pct`, `margen_desde_250_pct` (0 a 9999,99). Se aceptan en `POST /products` y `PATCH /products/:codigo`: ausente o `""` conserva, `null` borra. Un unitario no admite ninguno y un pesable por kilo no admite los dos de 250 g (`INVALID`); al cambiar de tipo o categoría los que dejan de corresponder se limpian. Guardarlos no cambia ningún precio.

| Ruta | Descripción |
|---|---|
| `POST /products` | **Carga manual.** Cuerpo: `nombre, marca, categoria, descripcion?, precio*, precio_costo? (vacío = conserva/NULL; `"-"` = sin costo), cantidad, distribuidor?, es_oferta?, codigo?`. **Sin `codigo`** crea el producto (código autogenerado). **Con `codigo`** actualiza el catálogo del existente y **suma** `cantidad` al stock. Respuesta: `{codigo, accion: "created"\|"stock_added"\|"updated", stock}`. |
| `GET /products?q=&limit=&offset=` | Listado paginado de activos, ordenado por nombre. `q` busca por nombre (sin tildes/mayúsculas) o por código (prefijo). `limit` 1–200 (50 por defecto). Respuesta: `{items[], total}`; cada ítem trae además `ultimo_ingreso`. |
| `POST /products/price-preview` | **Calculadora** (precio sugerido; no lee ni escribe productos). Cuerpo: `modalidad` (`unidad` \| `kilo` \| `tramos`), `precio_costo?, peso_pieza_kg?, merma_pct?, margen_pct?` (solo `unidad`), `margen_kg_pct?, margen_menor_250_pct?, margen_desde_250_pct?`. Respuesta `{modalidad, precio, precio_100g, precio_250g, precio_kg_referencia, costo_kg, faltan[], fuera_de_rango[]}`: lo que no se puede calcular va en `null`; un dato faltante se lista en `faltan` (no es error); formato inválido → 400. `precio` es por unidad o por kilo según la modalidad; `precio_100g`/`precio_250g` son por cada 100 g; `precio_kg_referencia` y `costo_kg` son informativos. |
| `GET /products/suggest?q=` | Autocompletado: hasta 10 productos; primero los que **empiezan** con el texto. Respuesta `{items[]}`. |
| `PATCH /products/:codigo` | Edita campos del catálogo (todos opcionales, al menos uno): `nombre, marca, descripcion, categoria, tipo, precio, precio_100g, precio_250g, precio_costo, es_oferta` y los datos de pieza (`descripcion: null` la borra). No cambia `stock` ni `codigo`. Si el cambio de `tipo` o `categoria` cambia la forma del precio (unidad ↔ kilo ↔ tramos de Fiambres) hay que enviar los precios nuevos. Respuesta `{codigo}`. |
| `PATCH /products/:codigo/stock` `{stock}` | Fija el stock a mano (valor absoluto, entero ≥ 0), en unitarios y pesables. Registra un movimiento de ajuste. |
| `DELETE /products` `{codes: [...]}` | Borrado lógico de 1 a 500 códigos. Respuesta `{deleted[], warnings[]}`: los códigos inexistentes no fallan, vuelven en `warnings`. |

## Carga masiva (`/imports/products`)

| Ruta | Descripción |
|---|---|
| `GET /imports/products/template` | Descarga `plantilla-productos.xlsx`. |
| `GET /imports/products/export` | Descarga `productos-AAAA-MM-DD.xlsx` con todos los productos activos (sin eliminados) en el formato de la plantilla, ordenados por categoría (alfabético), nombre y marca. Productos sin categoría al final. El distribuidor es el del último ingreso que lo tuvo. |
| `POST /imports/products/dry-run` | `multipart/form-data` con un campo `file` (`.xlsx`). **No guarda productos.** Respuesta: informe `{batchId, canContinue, summary, errors[], warnings[], totalErrors, totalWarnings, errorsTruncated, warningsTruncated}`. `batchId` es `null` si hay errores. Un pesable de Fiambres con `precio_250g` mayor que `precio_100g` agrega en `warnings` el código `TIER_PRICE_HIGHER` (no bloquea; si son iguales no avisa). |
| `POST /imports/products/:batchId/commit` | Aplica el lote validado en una transacción. Respuesta `{batchId, created, updated, stockAdded}`. Repetirlo responde 409 `ALREADY_COMMITTED`. |
| `DELETE /imports/products/:batchId` | Cancela un lote pendiente. 204. |

Formato del Excel y reglas de avisos/errores: [`carga-productos.md`](carga-productos.md) y [`backend/carga-masiva.md`](backend/carga-masiva.md).

## Etiquetas (`/labels`)

Cuerpo de ambas: `{codigo?, nombre?, peso_g?}` (al menos uno). Se identifica el producto por `codigo` o, si no viene, por `nombre` exacto. `peso_g` (entero 1–50.000) es obligatorio para pesables y se ignora en unitarios (el rango válido es 100 g a 50 kg).

| Ruta | Descripción |
|---|---|
| `POST /labels/preview` | Calcula sin imprimir. Respuesta `{codigo, nombre, tipo, peso_g, precio, precio_kg, svg}`. En un pesable sin `peso_g` devuelve solo el producto (`precio`, `precio_kg` y `svg` en `null`). |
| `POST /labels` | Calcula e imprime. Respuesta `{codigo, nombre, peso_g, precio, precio_kg, impreso: true}`. 502 si la impresora falla. |

## Ventas (`/sales`)

Ventas manuales, sin facturación. **No se editan** (no hay `PATCH`/`PUT`). El objeto venta: `{id, fecha, productos, precios, items[], total, forma_pago, pago_cliente, vuelto}`. `id` es `V-000123`; `productos` es `{codigo: cantidad}` y `precios` `{codigo: precio}`; `items[]` trae el detalle `{codigo, nombre, tipo, cantidad, precio_unitario, subtotal}`. `cantidad` son **unidades** en unitarios y **gramos** en fiambres; en un fiambre `precio_unitario` es el precio de toda la línea. Los precios se guardan al momento de la venta.

| Ruta | Descripción |
|---|---|
| `POST /sales` | Cuerpo: `{items: [{codigo, cantidad}], forma_pago: "efectivo"\|"transferencia"\|"debito", pago_cliente?}`. `pago_cliente` es obligatorio solo en efectivo y debe ser ≥ al total; el `vuelto` lo calcula el servidor. Unitarios: baja el stock (422 `INSUFFICIENT_STOCK` si no alcanza). Fiambres: peso en gramos (100 a 50.000), precio por tramo como en las etiquetas, **sin** descontar stock. Todo en una transacción. |
| `GET /sales?limit=&offset=` | Historial paginado (más nuevas primero, sin las borradas). `limit` 1–200 (50 por defecto). `{items[], total}`. |
| `DELETE /sales/:id?devolver_stock=true\|false` | Borrado lógico (la reconfirmación la pide el frontend). Con `devolver_stock=true` (por defecto) devuelve al stock las unidades de los unitarios (movimiento `sale_reversal`); con `false` no registra movimiento ni cambia el stock. Otro valor ⇒ 400. Los fiambres no se tocan. `{id, unidades_devueltas}`. |
| `GET /sales/stats` | Últimos 30 días (con hoy, hora de Buenos Aires): `{desde, hasta, total, ventas, ticket_promedio, serie[30]: {fecha, total, ventas}, mas_vendidos[5]: {codigo, nombre, tipo, cantidad, facturacion}}`. El ranking es por facturación. |
| `GET /sales/:id/receipt` | Vista previa del comprobante interno (no fiscal) de la venta: `{svg}`. 404 si no existe o está borrada; 400 si el id está mal formado. |
| `POST /sales/:id/receipt` | Imprime o reimprime el comprobante. Sin cuerpo: se arma solo con lo guardado. `{id, impreso: true}`. 30 por minuto; 404/400 como la vista previa; 502 `PRINTER_ERROR` si falla la impresora. Se audita (`receipt.print`) solo si salió bien. |
| `GET /sales/export` | Descarga `historial-de-ventas.xlsx` con todas las ventas no borradas (una fila por venta). |

## Salud
`GET /health` (sin sesión) → `{status: "ok", db: "up"}`. Falla con 500 si no hay conexión con la base.
