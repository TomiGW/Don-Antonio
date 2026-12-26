# Carga masiva por Excel

Código: `backend/src/modules/imports` (flujo y base de datos) y `backend/src/excel` (lectura segura del archivo). Requisitos y formato: [`../carga-productos.md`](../carga-productos.md). Endpoints: [`../api.md`](../api.md#carga-masiva-importsproducts).

## Flujo en dos pasos
```
Excel ──▶ dry-run: leer → validar → informar        (no escribe productos)
              │ sin errores
              ▼
         lote pendiente (import_batches, 30 min) ──▶ commit: aplica todo en una transacción
                                                  └─▶ cancel
```
El commit **no vuelve a leer el archivo**: usa las filas ya validadas guardadas en el lote.

## `modules/imports/routes.ts`
Registra `@fastify/multipart` (1 archivo, sin campos extra, tamaño máximo `IMPORT_MAX_FILE_BYTES`) y las 4 rutas. El `dry-run` rechaza con 415 todo lo que no termine en `.xlsx`. `GET .../template` entrega la plantilla y `GET .../export` el catálogo activo en el mismo formato (`listActiveForExport` en `modules/products/repo.ts`; sin auditoría, igual que la plantilla).

## `modules/imports/service.ts`
Constantes: lote vence a los 30 min; el informe devuelve como máximo 200 errores y 200 avisos (con el total real y un flag `truncated`).

### Paso 1: `dryRun(db, actor, buffer, config)`
Pasos internos (cada uno es una función):
1. **`parseProductsFile`** (ver abajo) lee el archivo; sus errores se traducen con `throwAsAppError`.
2. **`validateRows`**: cada fila pasa por `validateProductInput`. Los errores de formato se acumulan con su fila.
3. **`matchBlankCodesByName`**: a las filas **sin código** (y que no son oferta) cuyo nombre+marca ya existe, se les asigna el código de ese producto (se marcan `matchedByName` para el aviso).
4. **`checkCodes`**: con `classifyRows` detecta códigos **repetidos en el archivo** (error `DUPLICATE_CODE_IN_FILE`) y códigos que **ya existen** (aviso): `EXISTING_CODE`, `MATCHED_BY_NAME` o `REACTIVATED_CODE` (si el producto estaba eliminado).
5. **`checkNameBrandUniqueness`**: nombre+marca repetidos dentro del archivo (`DUPLICATE_PRODUCT_IN_FILE`) o que ya pertenecen a **otro** producto (`DUPLICATE_PRODUCT`). Las ofertas quedan exentas.
6. **`summarize`** arma el resumen y **`savePendingBatch`** guarda el lote (solo si no hay errores), marcando como vencidos los pendientes viejos y borrando los de más de 7 días.
7. Se audita `import.dry_run` y se devuelve el informe.

Helpers: `findByNameBrand` (consulta masiva por nombre+marca con `unnest`), `nameBrandKey`/`itemNameBrandKey` (clave de comparación), `capList`.

### Paso 2: `commitBatch(db, actor, batchId)`
Todo dentro de una transacción:
1. **Toma el lote** con `UPDATE ... SET status='committed' WHERE status='pending' AND no vencido`. Esto lo hace idempotente y evita que dos confirmaciones simultáneas apliquen dos veces. Si no lo obtiene, `throwWhyBatchNotPending` explica por qué (404 / 409 `ALREADY_COMMITTED` / 409 `BATCH_CANCELLED` / 410 `BATCH_EXPIRED`).
2. **`generateFreeCodes`**: a las filas sin código les asigna `P-######` libres (saltea los ya usados o reservados por el archivo).
3. **Reclasifica contra el estado actual** de la base (bloqueando las filas con `FOR UPDATE`): existentes → `UPDATE`, nuevos → `INSERT`. Ambas son una única consulta masiva con `unnest` (`INSERT_PRODUCTS_SQL`, `UPDATE_PRODUCTS_SQL`; el update además **reactiva** productos eliminados).
4. **`insertImportStockEntries`**: crea los distribuidores que falten y un ingreso por cada fila con cantidad > 0.
5. Audita `import.commit`. Si la base rechaza por nombre+marca (algo cambió desde el dry-run) responde 409 `DATA_CHANGED` y no se aplica nada.

`cancelBatch` pasa un lote pendiente a `cancelled` y vacía su contenido.

Tipos: `RowIssue` (error o aviso de una fila) e `ImportItem` (fila validada que se guarda en el lote).

## `excel/` — lectura segura
| Archivo | Responsabilidad |
|---|---|
| `zipcheck.ts` | `inspectXlsxZip(buffer)`: mira el índice del ZIP **sin descomprimir** y rechaza lo sospechoso: no es zip/xlsx, faltan `[Content_Types].xml`/`xl/workbook.xml`, macros (`vbaProject.bin`), ejecutables, rutas con `..` (zip-slip), zip64, más de 500 componentes o más de 40 MB descomprimidos (zip bomb). |
| `worker.mjs` | Corre en un *worker thread* con memoria acotada (384 MB) y timeout de 30 s. Lee la primera hoja con ExcelJS, convierte celdas a valores simples (**las fórmulas nunca se evalúan**; se usa el valor guardado), ignora filas vacías y las precargadas de la plantilla (solo `es_oferta=FALSE`), y corta al llegar al máximo de filas. Es JS plano para que Node lo cargue sin compilar. |
| `parse.ts` | `parseProductsFile`: valida el ZIP, lanza el worker, reconoce los encabezados (sin importar tildes/mayúsculas; `costo` equivale a `precio_costo`), exige las columnas obligatorias (`costo` no lo es: puede faltar la columna) y devuelve cada fila como objeto con los valores crudos. Una columna `tipo` (de planillas viejas) se ignora; una planilla sin `categoria` se rechaza con `MISSING_COLUMN`. |
| `errors.ts` | `ExcelError` con códigos estables (`NOT_XLSX`, `TOO_LARGE_UNCOMPRESSED`, `MISSING_COLUMN`, `EMPTY_FILE`, `TOO_MANY_ROWS`, `PARSE_FAILED`). |
| `template.ts` | `buildProductsExport(categorias, productos)`: misma hoja/validaciones que la plantilla (núcleo común `buildWorkbook`), con una fila por producto; textos guardados como cadenas (sin fórmulas) y validaciones hasta la última fila exportada. Reimportable, pero si hay más de `IMPORT_MAX_ROWS` (5000) productos el archivo exportado no entra en una carga. Productos sin categoría salen con `categoria` vacía y fallarían al reimportar. `buildTemplate(categorias)`: genera la plantilla con estilo, formatos de celda, listas desplegables (`categoria` con las categorías vigentes —se leen de una hoja oculta *Listas*, así acepta cualquier cantidad— y `TRUE/FALSE`), validaciones numéricas hasta la fila 1000, 4 filas precargadas y una hoja *Instrucciones*. Si se agrega una columna a la carga masiva hay que tocar: `HEADERS` acá, `REQUIRED_COLUMNS/OPTIONAL_COLUMNS` en `parse.ts` y la validación en `domain/validation.ts`. |

Columnas de la planilla: `codigo` (opcional), `nombre`, `marca`, `categoria` (desplegable), `tipo` (desplegable *Pesable* / *Unitario*), `descripcion` (opcional), `precio`, `precio_100g`, `precio_250g`, `cantidad` (obligatorias, salvo los precios que no correspondan al tipo y la categoría), `costo` (opcional: celda vacía = no se informa, en un producto existente conserva el costo actual; `-` = sin costo), `distribuidor` y `es_oferta` (opcionales).

**El tipo y la categoría definen los precios** (se resuelve en `modules/imports/service.ts`, que tiene acceso a las categorías de la base): la `categoria` tiene que existir y el `tipo` ser `pesable` o `unitario` (sin importar tildes/mayúsculas; si no, error `INVALID` en esa fila; sin la columna `tipo` la planilla se rechaza con `MISSING_COLUMN`). `precio` sirve para los unitarios (por unidad) y para los pesables (**por kilo**). Solo en un pesable de Fiambres se ignora `precio` si vino cargado y se exigen `precio_100g`/`precio_250g`; en todos los demás casos se ignoran `precio_100g`/`precio_250g` y se exige `precio` (`dropIrrelevantPrices`). Si en un pesable de Fiambres `precio_250g` es mayor que `precio_100g`, el dry-run agrega la advertencia `TIER_PRICE_HIGHER` en `warnings` (`checkTierPrices`); no bloquea la carga y con precios iguales no avisa. Estas advertencias van primeras en la lista (antes que las de códigos) para que el recorte a 200 no las oculte. Al confirmar el lote se guardan `category_id` y `description` (también al actualizar productos existentes).
