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
| 422 | `STOCK_ADJUST_NOT_ALLOWED` | Ajuste manual de stock sobre un unitario. |
| 422 | `MISSING_COLUMN`, `EMPTY_FILE`, `TOO_MANY_ROWS`, `TOO_LARGE_UNCOMPRESSED`, `PARSE_FAILED` | Problemas del archivo Excel (ver [carga masiva](backend/carga-masiva.md)). |
| 429 | `RATE_LIMITED` | Demasiadas solicitudes. |
| 502 | `PRINTER_ERROR` | No se pudo imprimir la etiqueta. |
| 500 | `INTERNAL` | Error no esperado (el detalle va solo al log del servidor). |

## Límites
| Qué | Valor | Variable |
|---|---|---|
| Solicitudes por minuto y por IP | 600 | `RATE_LIMIT_MAX` |
| Intentos de login por minuto | 5 | `LOGIN_RATE_LIMIT_MAX` |
| Etiquetas por minuto | 30 | — |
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
| `GET /categories` | Lista de categorías en orden de creación: `{items: [{id, nombre, pesable}]}`. Hoy solo *Fiambres* es `pesable`. |
| `POST /categories` `{nombre}` | Crea una categoría nueva **por unidad** (201 con `{id, nombre, pesable: false}`). El nombre es texto de hasta 40 caracteres, sin caracteres de control ni inicio de fórmula. 409 `DUPLICATE_CATEGORY` si ya existe (se compara sin tildes ni mayúsculas). La categoría queda disponible al instante para cargar productos y en la planilla de carga masiva. |

## Productos

El objeto producto de las respuestas: `{codigo, nombre, marca, descripcion, categoria, tipo, precio, precio_100g, precio_250g, precio_costo, stock, es_oferta}` (precios `null` cuando no aplican). `categoria` es el nombre de la categoría (`null` solo en productos viejos que todavía no tienen una) y `tipo` (`pesable` / `unitario`) **se deriva de la categoría**: Fiambres es pesable, todas las demás son por unidad. `tipo` ya no se envía. Ver [`modelo-de-datos.md`](modelo-de-datos.md).

| Ruta | Descripción |
|---|---|
| `POST /products` | **Carga manual.** Cuerpo: `nombre, marca, categoria, descripcion?, precio*, precio_costo, cantidad, distribuidor?, es_oferta?, codigo?`. **Sin `codigo`** crea el producto (código autogenerado). **Con `codigo`** actualiza el catálogo del existente y **suma** `cantidad` al stock. Respuesta: `{codigo, accion: "created"\|"stock_added"\|"updated", stock}`. |
| `GET /products?q=&limit=&offset=` | Listado paginado de activos, ordenado por nombre. `q` busca por nombre (sin tildes/mayúsculas) o por código (prefijo). `limit` 1–200 (50 por defecto). Respuesta: `{items[], total}`; cada ítem trae además `ultimo_ingreso`. |
| `GET /products/suggest?q=` | Autocompletado: hasta 10 productos; primero los que **empiezan** con el texto. Respuesta `{items[]}`. |
| `PATCH /products/:codigo` | Edita campos del catálogo (todos opcionales, al menos uno): `nombre, marca, descripcion, categoria, precio, precio_100g, precio_250g, precio_costo, es_oferta` (`descripcion: null` la borra). No cambia `stock` ni `codigo`. Si la nueva categoría cambia la forma de venta (por unidad ↔ Fiambres) hay que enviar los precios que corresponden a ella. Respuesta `{codigo}`. |
| `PATCH /products/:codigo/stock` `{stock}` | Fija el stock a mano. **Solo pesables** (422 si es unitario). Registra un movimiento de ajuste. |
| `DELETE /products` `{codes: [...]}` | Borrado lógico de 1 a 500 códigos. Respuesta `{deleted[], warnings[]}`: los códigos inexistentes no fallan, vuelven en `warnings`. |

## Carga masiva (`/imports/products`)

| Ruta | Descripción |
|---|---|
| `GET /imports/products/template` | Descarga `plantilla-productos.xlsx`. |
| `POST /imports/products/dry-run` | `multipart/form-data` con un campo `file` (`.xlsx`). **No guarda productos.** Respuesta: informe `{batchId, canContinue, summary, errors[], warnings[], totalErrors, totalWarnings, errorsTruncated, warningsTruncated}`. `batchId` es `null` si hay errores. |
| `POST /imports/products/:batchId/commit` | Aplica el lote validado en una transacción. Respuesta `{batchId, created, updated, stockAdded}`. Repetirlo responde 409 `ALREADY_COMMITTED`. |
| `DELETE /imports/products/:batchId` | Cancela un lote pendiente. 204. |

Formato del Excel y reglas de avisos/errores: [`carga-productos.md`](carga-productos.md) y [`backend/carga-masiva.md`](backend/carga-masiva.md).

## Etiquetas (`/labels`)

Cuerpo de ambas: `{codigo?, nombre?, peso_g?}` (al menos uno). Se identifica el producto por `codigo` o, si no viene, por `nombre` exacto. `peso_g` (entero 1–50.000) es obligatorio para pesables y se ignora en unitarios (el rango válido es 100 g a 50 kg).

| Ruta | Descripción |
|---|---|
| `POST /labels/preview` | Calcula sin imprimir. Respuesta `{codigo, nombre, tipo, peso_g, precio, precio_kg, svg}`. En un pesable sin `peso_g` devuelve solo el producto (`precio`, `precio_kg` y `svg` en `null`). |
| `POST /labels` | Calcula e imprime. Respuesta `{codigo, nombre, peso_g, precio, precio_kg, impreso: true}`. 502 si la impresora falla. |

## Salud
`GET /health` (sin sesión) → `{status: "ok", db: "up"}`. Falla con 500 si no hay conexión con la base.
