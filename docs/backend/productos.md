# Módulo de productos (`backend/src/modules/products`)

Catálogo y stock: carga manual, listado, autocompletado, edición, ajuste de stock y borrado lógico. Endpoints en [`../api.md`](../api.md#productos); datos en [`../modelo-de-datos.md`](../modelo-de-datos.md#producto-products).

Las consultas de `repo.ts` leen siempre de `PRODUCT_SELECT` (productos + nombre de la categoría); los filtros usan el alias `p`. Las categorías tienen su propio módulo: `modules/categories` (`GET/POST /categories`).

## `routes.ts`
Define las 6 rutas y sus schemas JSON; no tiene lógica. Puntos a saber:
- `requireAuth(app)` exige sesión antes de validar nada.
- Los campos del catálogo se aceptan como "escalar cualquiera" (`scalar`): el tipo y formato reales los valida `validateProductInput`, para que los mensajes sean los del requisito y no los de Ajv.
- Los *query params* llegan como texto y **no se convierten solos** (coerción desactivada): `limit` y `offset` se validan por patrón y se pasan a número en el handler (`limit` 1–200, 50 por defecto).
- `codeParam(req)` toma `:codigo` de la URL en mayúsculas.

## `service.ts` — reglas de negocio
| Función | Qué hace |
|---|---|
| `manualLoad(db, actor, raw)` | En **una transacción** lee las categorías, valida y: sin `codigo` crea el producto (código `P-######`); con `codigo` actualiza el catálogo del existente y **suma** `cantidad` al stock (404 si no existe). Si `cantidad > 0` registra el ingreso en `stock_entries` con su distribuidor y costo. Audita `product.create` / `product.stock_add`. Devuelve `{codigo, accion, stock}`. |
| `suggest(db, texto)` | Hasta 10 coincidencias por nombre (en cualquier parte, sin tildes/mayúsculas) o código (prefijo). Las que **empiezan** con el texto van primero. |
| `listProducts(db, {q, limit, offset})` | Página de productos activos ordenados por nombre + total; agrega `ultimo_ingreso`. La consulta de la página y la del total se ejecutan en paralelo con el mismo filtro. |
| `editProduct(db, actor, codigo, cambios)` | Mezcla los datos actuales con los `cambios` y vuelve a validar todo (así nunca queda un producto inválido). Si cambia el `tipo` o la forma del precio (unidad ↔ kilo ↔ tramos de Fiambres), descarta los precios viejos (un precio por unidad no vale como precio por kilo) para que se exijan los nuevos. Un producto viejo sin categoría exige elegir una. No toca el stock (reutiliza la actualización con `cantidad = 0`). |
| `adjustStock(db, actor, codigo, nuevoStock)` | Solo pesables (422 `STOCK_ADJUST_NOT_ALLOWED` si no). Registra un movimiento `adjustment` con la diferencia (puede ser negativa) y fija el stock. Si no cambió, no hace nada. |
| `deleteProducts(db, actor, codes)` | Valida el formato de los códigos, elimina duplicados de la lista y hace el borrado lógico en una sola consulta. Los códigos inexistentes vuelven como `warnings`, no como error. |

Helpers internos: `validatedOrThrow` (400 con detalle por campo) y `translateDuplicate` (convierte la violación del índice único de nombre+marca en 409 `DUPLICATE_PRODUCT`).

## `repo.ts` — SQL
| Función | Descripción |
|---|---|
| `toDto(fila)` | Fila de la base → objeto de la API (`name`→`nombre`, precios a número...). |
| `activeProductsFilter(texto)` | Arma el `WHERE` de búsqueda (nombre normalizado o código) con sus parámetros y escapa `% _ \` del texto del usuario. Lo comparten `suggest` y `listProducts`. |
| `findActiveByCode`, `findActiveForUpdate` | Producto activo por código; la segunda bloquea la fila para modificarla sin carreras. |
| `findActiveByName` | Productos activos con ese nombre exacto (máx. 2, para detectar ambigüedad; lo usan las etiquetas). |
| `upsertDistributor` | Crea el distribuidor si no existe (comparación normalizada) y devuelve su id. |
| `insertEntry` | Agrega un movimiento al libro de stock. |
| `insertProduct` | Inserta con código generado desde la secuencia; lanza `23505` si choca nombre+marca. |
| `updateProductAddStock` | Actualiza el catálogo y suma la cantidad; actualiza `last_entry_at` solo si la cantidad es > 0. |

## Invariantes que hay que respetar al modificar este módulo
1. **`products.stock == SUM(stock_entries.delta)`**: todo cambio de stock inserta un movimiento en la misma transacción.
2. Toda operación que cambia datos llama a `audit(...)` dentro de la transacción.
3. Los nombres de campo de la API están en español; las columnas, en inglés.
