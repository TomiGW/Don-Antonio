# Dominio (`backend/src/domain`)

Funciones **puras**: no tocan la base ni HTTP. Todo lo que es "regla del negocio" que se reutiliza vive acá y se prueba con tests unitarios (`backend/test/unit`).

## `normalize.ts`
`normalizeKey(texto)` → minúsculas, sin tildes, espacios colapsados y recortados. **La ñ se conserva** (se protege antes de quitar los diacríticos). Es la "clave de comparación" de nombres, marcas y distribuidores: la base guarda el resultado en `name_key`, `brand_key` y `distributors.name_key`. Si se cambia esta función hay que recalcular esas columnas.

## `categories.ts`
Tipos y ayudas de categorías: `Category` (`{id, nombre, tramos}`), `indexCategories` (índice por nombre normalizado), `findCategory`, `parseKind` (lee "pesable"/"unitario") y `priceShape(tipo, categoria)` (`'tiers'` = dos precios por 100 g, `precio_100g` y `precio_250g` (desde 250 g), `'single'` = solo `precio`). La lista de categorías sale de la base (`modules/categories`); la validación recibe ese índice y no consulta nada por su cuenta.

## `validation.ts`
`validateProductInput(raw, categorias, { requireCode? })` (`categorias` es el índice de `domain/categories.ts`) es **la** validación de un producto, usada por la carga manual, la edición y cada fila del Excel. Recibe datos crudos (strings, números, booleanos, `null`) y devuelve `{ ok: true, value: ProductInput }` o `{ ok: false, errors: FieldError[] }` con **todos** los errores juntos.

Qué normaliza y exige:
| Campo | Regla |
|---|---|
| `codigo` | Opcional. `^[A-Za-z0-9._-]{1,32}$`; se pasa a mayúsculas. `PRODUCT_CODE_PATTERN` / `PRODUCT_CODE_RE` se reutilizan en rutas y borrado. |
| `nombre`, `marca` | Obligatorios; máx. 120 / 80; sin caracteres de control; pueden empezar con `= + - @` (son texto: SQL siempre parametrizado, exports de ventas con apóstrofe y export de productos como cadena, nunca fórmula). |
| `descripcion` | Opcional; máx. 500; mismas reglas de texto. |
| `categoria` | Obligatoria; tiene que ser una categoría existente (se compara sin tildes/mayúsculas y se devuelve con su nombre oficial + `categoria_id`). Se combina libremente con el `tipo`. |
| `tipo` | Obligatorio: `pesable` o `unitario` (sin importar mayúsculas/tildes). |
| Precios | Unitario (de cualquier categoría) o pesable de una categoría sin tramos: `precio` obligatorio (por unidad o **por kilo**) y `precio_100g/250g` prohibidos. Pesable de una categoría con tramos (Fiambres): `precio_100g` y `precio_250g` obligatorios y `precio` prohibido. `precio_costo` es opcional: vacío = no informado (producto nuevo → sin costo/NULL; existente → conserva el costo actual), `-` = sin costo (borra el de un existente), número ≥ 0 = costo; otra cosa es `INVALID`. Acepta `12,5` o `12.5`, máx. 2 decimales, entre 0 y 9.999.999,99; se devuelve como texto `"12.50"`. |
| Datos de pieza | `peso_pieza_kg` (0,001 a 999.999,999), `merma_pct` (0 a 99,99), `margen_kg_pct` / `margen_menor_250_pct` / `margen_desde_250_pct` (0 a 9999,99). Opcionales: ausente o vacío = conserva, `null` = borra. `pieceFieldsFor(tipo, forma)` dice cuáles corresponden; los demás son `INVALID` si vienen y quedan en `null`. En pesables `precio_costo` es el costo de la pieza. |
| `cantidad` | Obligatoria; entero 0–1.000.000. |
| `distribuidor` | Opcional; mismas reglas de texto (máx. 80). |
| `es_oferta` | Opcional; acepta `true/false`, `sí/no`, `1/0`; vacío = `false`. |

Piezas internas: `parseText`, `parseMoney`, `parseQuantity`, `parseBoolean` (cada una devuelve `null` si el valor es inválido) y `FieldErrorCollector` (acumula los errores). Mensajes: `missingMsg(campo)` e `invalidMsg(campo)` son los textos exigidos por el cliente.

`validatePreviewInput(raw)` valida la entrada de `POST /products/price-preview` y la pasa a las unidades enteras de `suggestPrice`.

## `pricing.ts`
Precio **sugerido** (calculadora); no interviene en el cobro. `suggestPrice(entrada)` recibe la modalidad (`unidad` / `kilo` / `tramos`), costo en centavos, peso en gramos y merma y recargos en centésimas de %. Aritmética `BigInt` con un solo redondeo al final:
- unidad: `C × (10000 + G) / 10000`
- por kilo: `C × 1000 × (10000 + G) / (W × (10000 − M))`
- cada 100 g: `C × 100 × (10000 + G) / (W × (10000 − M))`

En pesables `C` es el costo de la pieza; la merma se aplica una sola vez. Devuelve `null` en lo que no se puede calcular, con `missing` (datos faltantes) y `outOfRange` (resultados sobre 9.999.999,99).

## `classify.ts`
`classifyRows(filas, codigosExistentes)` se usa en la carga masiva para separar las filas con código en tres grupos: **duplicadas dentro del archivo** (error), **existentes en el sistema** (advertencia) y **nuevas**. Las duplicadas no se cuentan como existentes ni nuevas.

## `labelPrice.ts`
Cálculo del valor de una etiqueta, **siempre en centavos enteros**.
- Constantes: `MIN_WEIGHT_G = 100`, `MAX_WEIGHT_G = 50.000`, `TIER_250_FROM_G = 250`.
- `calcLabelPrice(producto, pesoG?)` → `{ totalCents, kgCents, tier }`. Unitario: su precio, sin precio por kg. Pesable con tramos (Fiambres): tramo **100 g** si el peso es menor a 250 g, tramo **250 g** si es mayor o igual; los dos precios son por cada 100 g, así que total = `peso × precioTramo / 100` redondeado al centavo y precio por kg = `precioTramo × 10` (`tier` solo identifica el tramo). Pesable por kilo (sin `price_100g`): total = `peso × precio / 1000` redondeado al centavo, precio por kg = `precio` y `tier = null`.
- `centsToNumber(c)`: centavos → pesos para la respuesta JSON.
El frontend tiene el mismo rango de peso (`WEIGHT_MIN_G/MAX_G` en `api/labels.ts`) solo para validar rápido; el cálculo es únicamente del backend.
