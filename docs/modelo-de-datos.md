# Modelo de datos

Todos los objetos del sistema, sus atributos y las reglas que los gobiernan. La definición real está en
[`backend/src/db/migrations/001_init.sql`](../backend/src/db/migrations/001_init.sql); este documento la explica.

Convención: en la base los nombres están en inglés (`products.name`); en la API están en español (`nombre`). La tabla de equivalencias de cada objeto está en su sección.

## Mapa de objetos

```
 Distribuidor (distributors) ◀── Ingreso de stock (stock_entries) ──▶ Producto (products)
                                          ▲
                                          └── (opcional) Lote de carga masiva (import_batches)

 Auditoría (audit_log)  ← una fila por cada acción del administrador (no se relaciona por clave con las demás)
```

El **administrador** no es una tabla: usuario y hash de clave vienen de variables de entorno (`ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`).

---

## Categoría (`categories`)

Agrupa los productos. Se cargan 6 al crear la base (migración `002_categories.sql`): *Fiambres*, *Lacteos*, *Pastas*, *Conservar*, *Bebidas* y *Veganos*. Se pueden agregar más desde la API/pantalla; nunca se borran.

| Campo API | Columna | Tipo | Descripción y reglas |
|---|---|---|---|
| `id` | `id` | entero | Identificador. |
| `nombre` | `name` | texto | Máx. 40, mismas reglas de texto que `nombre` de producto. |
| — | `name_key` | texto, único | Nombre normalizado (sin tildes/mayúsculas): "Lácteos" y "lacteos" son la misma categoría (409 `DUPLICATE_CATEGORY`). |
| `tramos` | `tiered_pricing` | booleano | `true` = los productos **pesables** de la categoría se cobran por tramos (precio por 100 g, con un precio menor desde 250 g). Solo Fiambres. Las categorías nuevas son siempre `false` (sus pesables se cobran por kilo). Antes de la migración `004_weight_pricing.sql` la columna se llamaba `is_weighable`. |

**Qué tiene que ver con el producto:** el `tipo` (`products.kind`) **se elige al cargar y es independiente de la categoría**. La categoría solo decide cómo se cobra un pesable: por tramos (`tramos = true`) o por kilo.

## Producto (`products`)

Un artículo del catálogo. Es lo que se lista, edita, elimina y etiqueta.

| Campo API | Columna | Tipo | Descripción y reglas |
|---|---|---|---|
| `codigo` | `code` | texto, único | Identificador visible. Autogenerado `P-000123` (secuencia `product_code_seq`) o propio desde Excel. Letras, números, `.`, `-`, `_`; máx. 32; se guarda en **MAYÚSCULAS**. |
| `nombre` | `name` | texto | Obligatorio, máx. 120. Sin caracteres de control. Puede empezar con `= + - @` (es texto, nunca se evalúa). |
| `marca` | `brand` | texto | Obligatorio, máx. 80. Mismas reglas de texto. |
| — | `name_key`, `brand_key` | texto | `nombre`/`marca` **normalizados** (minúsculas, sin tildes, la ñ se conserva, espacios colapsados). Sirven para buscar y para la regla de unicidad. Los mantiene el backend. |
| `descripcion` | `description` | texto, nulo | Opcional, máx. 500. Mismas reglas de texto que `nombre`. |
| `categoria` | `category_id` | → `categories`, nulo | Obligatoria al cargar o editar. Se envía el **nombre** (sin importar tildes/mayúsculas). Nulo solo en productos anteriores a las categorías que son por unidad: al editarlos hay que elegir una. |
| `tipo` | `kind` | `pesable` \| `unitario` | Obligatorio al cargar. Se puede combinar con cualquier categoría. Define qué precios aplican (ver abajo). |
| `precio` | `price_unit` | dinero, nulo | Precio **por unidad** en un unitario, o **por kilo** en un pesable de una categoría sin tramos. No se usa en un pesable de Fiambres. |
| `precio_100g` | `price_100g` | dinero, nulo | Precio cada 100 g. **Solo pesables de una categoría con tramos (Fiambres).** Se aplica a pedidos de menos de 250 g. |
| `precio_250g` | `price_250g` | dinero, nulo | Precio cada 100 g con descuento. Ídem. Se aplica a pedidos de 250 g o más. |
| `precio_costo` | `cost_price` | dinero | Costo por unidad en un unitario; **costo de la pieza completa** en un pesable (no por kilo). Opcional (NULL = sin costo), ≥ 0 si se informa. Al cargar: vacío = no se informa (producto nuevo → NULL; existente → conserva el costo actual); un guion `-` = dejar sin costo (en un existente lo borra). **Riesgo:** al ser NULL, todo cálculo con él (margen, totales, reportes) debe tratar el null explícitamente o dará NaN/0 (ver ESQUEMA_PROYECTO.md §13, "Riesgos y pendientes: costo opcional"). |
| `peso_pieza_kg` | `piece_weight_kg` | decimal(9,3), nulo | Peso de la pieza en kg, > 0. Solo pesables. Con el costo de la pieza da el costo por kilo. |
| `merma_pct` | `waste_pct` | decimal(5,2), nulo | % de peso que se pierde, 0 a 99,99 (NULL = 0). Solo pesables. |
| `margen_kg_pct` | `margin_kg_pct` | decimal(6,2), nulo | % de recargo del precio por kilo (en Fiambres es solo de referencia). Solo pesables. |
| `margen_menor_250_pct` | `margin_lt250_pct` | decimal(6,2), nulo | % del precio cada 100 g para menos de 250 g. Solo pesables con tramos. |
| `margen_desde_250_pct` | `margin_gte250_pct` | decimal(6,2), nulo | % del precio cada 100 g desde 250 g. Solo pesables con tramos. |
| `stock` | `stock` | entero | Unidades disponibles. Siempre igual a la suma de los `delta` de sus ingresos. Lo cambian los ingresos (carga manual/masiva), el ajuste manual y, en los unitarios, las ventas (ver los movimientos). |
| `es_oferta` | `is_offer` | booleano | Las ofertas pueden repetir nombre+marca de otro producto. |
| `ultimo_ingreso` | `last_entry_at` | fecha y hora, nulo | Último ingreso con cantidad > 0. Solo aparece en el listado. |
| — | `deleted_at` | fecha y hora, nulo | Borrado lógico: si tiene valor, el producto está eliminado y no se ve ni se lista. |
| — | `created_at`, `updated_at` | fecha y hora | Auditoría de fila. |

**Reglas (las hace cumplir la base y también el backend):**
- **Precios según tipo y categoría:** unitario ⇒ solo `precio` (por unidad); pesable de Fiambres ⇒ solo `precio_100g` y `precio_250g`; pesable de otra categoría ⇒ solo `precio` (por kilo). La base solo garantiza la forma (`precio` solo, o los dos tramos y solo si es pesable); cuál corresponde lo valida el backend. Restricción `products_prices_match_kind`.
- **Unicidad:** no puede haber dos productos **activos y no-oferta** con el mismo `nombre`+`marca` (comparados normalizados). Índice único parcial `products_unique_name_brand`. Al violarla la API responde 409 `DUPLICATE_PRODUCT`.
- **Dinero:** `NUMERIC(12,2)` en la base (hasta 9.999.999,99); en la API llega como número y en el backend se maneja como texto con 2 decimales para no perder precisión.
- **Cantidad:** entero entre 0 y 1.000.000.
- **Eliminar** no borra la fila: pone `deleted_at`. Un producto eliminado puede **reactivarse** si una carga masiva usa su código, y su nombre+marca queda libre para volver a usarse.

## Ingreso de stock (`stock_entries`)

**Libro de movimientos inmutable**: cada fila es un cambio de stock. Nunca se edita ni se borra.

| Columna | Tipo | Descripción |
|---|---|---|
| `id` | bigserial | Identificador. |
| `product_id` | → `products.id` | Producto afectado. |
| `distributor_id` | → `distributors.id`, nulo | Quién lo vendió (nulo en ajustes). |
| `delta` | entero | Unidades que se suman (positivas) o restan (negativas: ventas y ajustes a la baja). Restricción: `manual` e `import` no pueden ser negativos. |
| `unit_cost` | dinero ≥ 0, nulo | Costo por unidad o por pieza de ese movimiento (copia el costo del producto; NULL si el producto no tiene costo). |
| `entered_at` | fecha y hora | Cuándo ingresó. |
| `source` | `manual` \| `import` \| `adjustment` \| `sale` \| `sale_reversal` \| `whole_unit` | Origen: carga manual, carga masiva, ajuste manual, venta o borrado de venta (`whole_unit`: solo histórico). |
| `import_batch_id` | uuid, nulo | Lote de carga masiva que lo generó. |

Un mismo producto puede tener muchos ingresos; se distinguen por distribuidor y fecha/hora (requisito del cliente).

Orígenes (`source`): `manual`, `import` (ingresos, siempre positivos), `adjustment` (ajuste manual de stock), `sale` (venta de un unitario, negativo), `sale_reversal` (devolución al borrar una venta, positivo) y `whole_unit` (histórico: pieza entera dada de baja con la función *Reducir stock*, ya quitada; −1). Solo `manual` e `import` están obligados a no ser negativos (restricción `stock_entries_delta_sign`).

## Venta (`sales`) y línea de venta (`sale_items`)

Una venta manual, sin facturación (migración `003_sales.sql`). **No se edita**; borrarla es lógico (`deleted_at`) y, salvo que se elija no hacerlo, devuelve al stock las unidades de los unitarios.

| Campo API | Columna | Descripción y reglas |
|---|---|---|
| `id` | `code` | `V-000123` (secuencia `sale_code_seq`), único. |
| `fecha` | `sold_at` | Cuándo se registró. |
| `total` | `total` | Precio final (`NUMERIC(12,2)`), suma de las líneas. |
| `forma_pago` | `payment_method` | `efectivo`, `transferencia` o `debito`. |
| `pago_cliente`, `vuelto` | `amount_paid`, `change_given` | Solo en efectivo (restricción `sales_cash_fields`): `pago ≥ total` y `vuelto = pago − total`; en las demás formas son nulos. |

`sale_items`: `product_id`, `product_code` y `product_name` (copias del momento), `kind`, `quantity` (**unidades** en unitarios, **gramos** en fiambres), `unit_price` (precio por unidad; en fiambres el precio calculado de la línea) y `line_total`. Se guarda el precio vigente en la venta: editar el producto después no la modifica.

## Distribuidor (`distributors`)

Proveedor de los productos. Se crea solo al cargar stock con un distribuidor nuevo.

| Columna | Descripción |
|---|---|
| `id` | Identificador. |
| `name` | Nombre tal como se escribió la primera vez. |
| `name_key` | Nombre normalizado, **único**: "Distribuidora Sur" y "distribuidora  sur" son el mismo. |

## Lote de carga masiva (`import_batches`)

Estado intermedio entre "validar el Excel" y "confirmar la carga".

| Columna | Descripción |
|---|---|
| `id` (uuid) | Es el `batchId` que recibe el frontend. |
| `status` | `pending` (esperando confirmación) → `committed` (aplicado) · `cancelled` · `expired`. |
| `file_sha256` | Huella del archivo subido (trazabilidad). |
| `payload` | Filas **ya validadas**, en JSON. El commit usa esto y **no vuelve a leer el archivo**. Se vacía al cancelar/vencer. |
| `report` | Resumen del dry-run (`totalRows`, `newProducts`, ...). |
| `expires_at` | Vence a los **30 minutos**. |
| `created_at` | Los lotes no confirmados se borran a los 7 días. |

Solo se crea un lote si el archivo **no tiene errores**.

## Auditoría (`audit_log`)

Una fila por acción del administrador, escrita en la misma transacción que el cambio.

| Columna | Descripción |
|---|---|
| `at` | Cuándo. |
| `actor` | Usuario (hoy siempre `admin`). |
| `action` | Qué pasó (lista abajo). |
| `detail` | JSON con datos de la acción (código, cantidades, huella del archivo...). Nunca guarda contraseñas ni tokens. |

Acciones: `product.create`, `product.stock_add`, `product.edit`, `product.stock_adjust`, `product.whole_unit_sold` (histórico), `product.delete`, `sale.create`, `sale.delete`, `import.dry_run`, `import.commit`, `import.cancel`, `label.print`, `receipt.print`.

## Control de migraciones (`schema_migrations`)

`name` (archivo `.sql` aplicado) y `applied_at`. La crea el propio sistema; ver [`backend/infraestructura.md`](backend/infraestructura.md).

---

## Objetos que existen solo en la API (no son tablas)

### Datos de entrada de un producto (`ProductInput`)
Lo que produce la validación (`domain/validation.ts`) a partir de un formulario o una fila de Excel. Es el mismo objeto en los tres flujos (carga manual, edición, carga masiva).
`codigo` (nulo = producto nuevo) · `nombre` · `marca` · `descripcion` · `categoria` / `categoria_id` · `tipo` · `precio` · `precio_100g` · `precio_250g` · `precio_costo` · `peso_pieza_kg` · `merma_pct` · `margen_kg_pct` · `margen_menor_250_pct` · `margen_desde_250_pct` · `cantidad` (unidades que **ingresan**, no el stock total) · `distribuidor` · `es_oferta`.

### Etiqueta
Se arma al vuelo, no se guarda: producto + peso (si es pesable) + precio calculado (en centavos) + fecha/hora de impresión. Ver [`etiquetas.md`](etiquetas.md).

### Informe de carga masiva (`dry-run`)
`batchId` (nulo si hay errores) · `canContinue` · `summary` (`totalRows`, `newProducts`, `existingProducts`, `codesToGenerate`, `errorRows`, `unitsToAdd`) · `errors[]` y `warnings[]` (cada uno con `row`, `codigo`, `field?`, `code`, `message`; se devuelven hasta 200 y se informa el total real).

### Sesión
Un **access token** JWT (15 min, se envía en `Authorization: Bearer`) y un **refresh token** JWT (7 días, cookie `refresh_token` `httpOnly`, `SameSite=Strict`, ruta `/api/v1/auth`).

---

## Datos previstos pero todavía sin implementar
Tickets/facturas (archivo), fotos de producto y productos destacados. Están descriptos como sugerencia en [`CONTEXTO_PROYECTO.md`](CONTEXTO_PROYECTO.md) (§5).
