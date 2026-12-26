# Don Antonio — Esquema completo del proyecto (estado actual)

> Documento de traspaso pensado para que otro agente (Opus) construya un **artifact** (mapa visual/interactivo del sistema).
> Generado leyendo el código real de la rama `prod` (último commit `48a814a "Fix pesables con precio por kilo"`), no solo la documentación.
> Donde la documentación existente y el código difieren, **manda el código** y se marca como ⚠️.

---

## 0. Sugerencia para el artifact

Vistas recomendadas (pestañas o secciones):

1. **Negocio y propósito** (§1) — qué es, para quién, problema que resuelve.
2. **Arquitectura y conexiones** (§3, §10) — diagrama de capas/componentes con flechas (navegador → API → PostgreSQL / impresora / Excel).
3. **Mapa de pantallas y flujos de usuario** (§5, §7) — cómo se navega y qué dispara cada acción.
4. **Modelo de datos (ER)** (§4) — tablas, claves, restricciones y el libro de stock.
5. **API** (§6) — tabla filtrable por módulo, con auth y límites.
6. **Reglas de negocio** (§8) — precios por tipo/categoría, stock, ventas, etiquetas.
7. **Estado y roadmap** (§12, §13) — implementado / parcial / no implementado / discrepancias.

Paleta de la propia app, útil para que el artifact "se vea de la casa": crema `#F7F1E3`, superficie `#FFFDF7`, tinta `#2B2A24`, apagado `#7A7566`, línea `#E6DCC3`, **bosque `#23483A`** (primario), salvia `#DCE8D8`, **mostaza `#E3A82B`** (acento), mostaza suave `#F8E7B5`, **ciruela `#7B2D4E`** (alerta), ciruela suave `#F1D9E3`. Títulos en **Fraunces**, texto en **DM Sans**.

---

## 1. La idea de negocio

**Don Antonio** es un local familiar de **fiambres y almacén** (alimentos caseros, venta al por menor) en **Marítimo, Argentina**. Lema en la UI: *"Amor de familia."*

- **Problema:** el local necesita controlar **catálogo, stock y ventas** y poder **imprimir etiquetas de precio** de productos que se venden por peso (fiambres cortados al momento) y por unidad.
- **Solución:** una **app web de administración de uso interno** (dueño + personal; **no es una tienda pública**), instalada **en una PC con Windows del local**, sin depender de la nube.
- **Idioma/Locale:** español (Argentina). Moneda pesos (`$ 4.862.300,50`). Zona horaria `America/Argentina/Buenos_Aires`.
- **Requisitos originales del cliente** (`docs/context.md`): panel con métricas del mes y comparativa con el anterior, ranking de más vendidos (semana/mes/año), slider de productos destacados con su stock, buscador general, página de ventas con tickets, página de ingresos de stock, productos únicos salvo ofertas, múltiples ingresos por producto distinguidos por distribuidor y fecha/hora.
- **Qué se implementó realmente** es un subconjunto más pragmático (ver §12): catálogo + stock + carga masiva por Excel + etiquetas térmicas + ventas manuales + dashboard de 30 días.

### Actores
| Actor | Descripción |
|---|---|
| **Administrador (único usuario)** | Dueño/personal. Usuario `admin` y hash de clave en variables de entorno (no hay tabla de usuarios ni roles). |
| **Técnico/instalador** | Quien instala en la PC del cliente, hace backups, resetea la clave. |
| **Impresora SCH-370B** | Impresora térmica de etiquetas (54 × 43 mm), USB vía spooler de Windows. |

### Conceptos de dominio clave
- **Producto** con **categoría** (Fiambres, Lacteos, Pastas, Conservar, Bebidas, Veganos; ampliable) y **tipo** (`unitario` | `pesable`), que se eligen **independientemente**.
- **Cómo se cobra** depende de la combinación tipo+categoría (§8.1).
- **Stock** = suma de movimientos inmutables de un **libro** (`stock_entries`).
- **Ingreso de stock** = movimiento positivo con distribuidor y costo.
- **Venta** manual (sin facturación) con carrito, forma de pago y vuelto.
- **Oferta** = producto marcado que puede repetir nombre+marca de otro.
- **Etiqueta** = cálculo de precio por peso + impresión TSPL; se arma al vuelo, no se guarda.

---

## 2. Stack tecnológico

| Capa | Tecnología |
|---|---|
| Frontend | React 19, TypeScript 7, Vite 8, react-router-dom 7, oxlint. **Sin librerías de UI ni de gráficos** (SVG a mano, CSS propio de 249 líneas con variables). |
| Backend | Node 24 (mín. 20), **Fastify 5**, TypeScript, `tsx` (se ejecuta sin compilar). |
| Seguridad | `@fastify/helmet`, `@fastify/cors`, `@fastify/cookie`, `@fastify/jwt` (HS256), `@fastify/rate-limit`, **argon2id**. |
| Base de datos | **PostgreSQL 17** vía `pg`. Tests con **PGlite** (Postgres en memoria, sin Docker). |
| Excel | `exceljs` (plantilla, export y lectura) + worker thread con memoria limitada. |
| Impresión | Comandos **TSPL** enviados RAW al spooler de Windows (PowerShell + `winspool.drv`), o TCP :9100, o ninguna. |
| Tests | **Vitest 5**, ~254 casos (unit, integration, security, perf). |
| Despliegue local | `.bat` + PowerShell (instalador, iniciador, backup). |
| Infra nube (solo en ramas) | Terraform sobre **Oracle Cloud (OCI) Always Free**; GitHub Actions. |

Repo: monolito en un solo repositorio, carpetas `backend/`, `frontend/`, `despliegue/`, `docs/`, `infra/`.

---

## 3. Arquitectura

```
┌─────────────────────────┐   HTTPS/HTTP  /api/v1 (JSON, Bearer JWT + cookie refresh)
│  Navegador (Chrome/Edge)│ ─────────────────────────────────────────────┐
│  React SPA              │ ◀────────────────────────────────────────────┤
└─────────────────────────┘                                               ▼
                                              ┌─────────────────────────────────────────┐
  (producción local: la propia API             │  Backend Fastify (1 proceso, puerto 3000)│
   sirve el build del frontend con             │  • helmet / CORS / rate-limit / JWT      │
   @fastify/static + fallback a index.html)    │  • módulos: auth · categories · products │
                                               │    · imports · labels · sales            │
                                               │  • domain/ (reglas puras) · db/ · excel/ │
                                               │    · printing/                           │
                                               └───────┬───────────────┬──────────┬───────┘
                                                       │               │          │
                                                       ▼               ▼          ▼
                                              ┌────────────┐   ┌────────────┐  ┌──────────────────┐
                                              │ PostgreSQL │   │ Worker     │  │ Impresora SCH-370B│
                                              │ 17         │   │ (parseo    │  │ (spooler Windows │
                                              │ (donantonio│   │  .xlsx)    │  │  RAW / TCP 9100) │
                                              └────────────┘   └────────────┘  └──────────────────┘
```

**Decisiones de arquitectura**
- **Monolito de 1 proceso**: en producción local `FRONTEND_DIST=../frontend/dist` hace que la API entregue también la web (un solo origen → cookie `SameSite=Strict` sin CORS). En desarrollo, Vite (:5173) hace proxy de `/api` a :3000.
- **Capas por módulo**: `routes.ts` (HTTP + JSON schema/Ajv) → `service.ts` (reglas de negocio, transacciones, auditoría) → `repo.ts` (solo SQL). La lógica pura vive en `domain/` y es testeable sin base.
- **Abstracción `Db`** (`query`, `exec`, `tx`, `close`): implementaciones `pg` (real) y PGlite (tests). Los servicios reciben `Db`/`Queryable`; los tests inyectan base en memoria e impresora falsa.
- **Dinero**: `NUMERIC(12,2)` en DB; en cálculo, **centavos enteros**; en tránsito, strings de 2 decimales. Nunca float.
- **Borrado lógico** (`deleted_at`) en productos y ventas.
- **Auditoría** (`audit_log`) escrita **en la misma transacción** que cada cambio.
- **Validación estricta**: Ajv con `removeAdditional:false`, `coerceTypes:false`; mensajes de error unificados (`Falta cargar el siguiente dato: 'x'.` / `El valor cargado en 'x' es incorrecto.`).

### Arranque del backend (`server.ts`)
`loadConfig()` (falla si `JWT_SECRET` < 32 chars o falta `DATABASE_URL`) → `createPgDb()` → `migrate()` (aplica `.sql` pendientes y registra en `schema_migrations`) → `buildApp()` → `listen(HOST:PORT)`. Cierra limpio con SIGINT/SIGTERM.

---

## 4. Modelo de datos (PostgreSQL)

Migraciones en `backend/src/db/migrations/`: `001_init` → `002_categories` → `003_sales` → `004_weight_pricing` → `005_cost_optional` → `006_piece_pricing`. Convención: DB en inglés, API en español.

### 4.1 Diagrama relacional

```
categories ─────────────┐ (category_id, nullable)
                        ▼
distributors ◀── stock_entries ──▶ products ◀── sale_items ──▶ sales
(distributor_id,   (libro inmutable   (product_id)   (product_id +   (sale_id)
 nullable)          de movimientos)                    copias snapshot)
                        │ import_batch_id (uuid, sin FK)
                        ▼
                  import_batches                audit_log  (sin FK: una fila por acción)
schema_migrations (control interno)
Secuencias: product_code_seq → 'P-000123' · sale_code_seq → 'V-000123'
```

### 4.2 Tablas

**`categories`** — `id`, `name`, `name_key` (único, normalizado sin tildes/mayúsculas), `tiered_pricing` (bool; antes `is_weighable`), `created_at`. Semilla: Fiambres (`tiered_pricing=true`), Lacteos, Pastas, Conservar, Bebidas, Veganos. Las nuevas se crean con `false`. **Nunca se borran.**

**`products`** — `id`, `code` (único; `P-000123` autogenerado o propio del Excel, ≤32 chars `[A-Za-z0-9._-]`, se guarda en MAYÚSCULAS), `name` (≤120), `brand` (≤80), `name_key`, `brand_key`, `description` (≤500, nulo), `category_id` → categories (nulo en productos legados), `kind` enum `pesable|unitario`, `price_unit`, `price_100g`, `price_250g` (todos `numeric(12,2)` nulos según caso), `cost_price` (≥0, **nulo = sin costo**; opcional; por unidad en unitarios y **por pieza** en pesables), `piece_weight_kg`, `waste_pct`, `margin_kg_pct`, `margin_lt250_pct`, `margin_gte250_pct` (datos de pieza de los pesables, todos nulos; migración 006), `stock` int, `is_offer` bool, `last_entry_at`, `deleted_at`, `created_at`, `updated_at`.
- CHECK `products_prices_match_kind` (migración 004): o bien `price_unit` solo; o bien (`pesable` con `price_100g` y `price_250g` y sin `price_unit`).
- Índice único parcial `products_unique_name_brand (name_key, brand_key) WHERE NOT is_offer AND deleted_at IS NULL`.
- Índices: `name_key text_pattern_ops`, `category_id`.

**`distributors`** — `id`, `name`, `name_key` (único). Se crean solos al cargar stock con un distribuidor nuevo.

**`stock_entries`** (libro de movimientos, **inmutable**; `products.stock = SUM(delta)`) — `id`, `product_id` → products, `distributor_id` → distributors (nulo), `delta` int, `unit_cost` (nulo si el producto no tiene costo), `entered_at`, `source` enum, `import_batch_id` uuid.
- `source`: `manual` · `import` (ingresos, deben ser ≥0) · `adjustment` (ajuste manual de stock, puede ser negativo) · `sale` (−, venta de unitario) · `sale_reversal` (+, al borrar venta) · `whole_unit` (−1, solo histórico: la función "Reducir stock" se quitó).
- CHECK `stock_entries_delta_sign`: `manual`/`import` ⇒ `delta ≥ 0`.

**`sales`** — `id`, `code` (`V-000123`, único), `sold_at`, `total`, `payment_method` enum (`efectivo|transferencia|debito`), `amount_paid`, `change_given`, `deleted_at`, `created_at`. CHECK `sales_cash_fields`: efectivo ⇒ `amount_paid ≥ total` y `change = paid − total`; otros ⇒ ambos nulos.

**`sale_items`** — `id`, `sale_id`, `product_id`, **snapshots** `product_code`, `product_name`, `kind`, `quantity` (**unidades** en unitarios, **gramos** en pesables), `unit_price` (precio por unidad; en pesables, precio de toda la línea), `line_total`. El precio queda congelado: editar el producto no altera ventas pasadas.

**`import_batches`** — `id` uuid (= `batchId`), `status` (`pending→committed|cancelled|expired`), `file_sha256`, `payload` jsonb (filas ya validadas; el commit **no relee el archivo**), `report` jsonb, `expires_at` (30 min), `created_at` (se purgan no confirmados a los 7 días).

**`audit_log`** — `id`, `at`, `actor`, `action`, `detail` jsonb. Acciones: `product.create`, `product.stock_add`, `product.edit`, `product.stock_adjust`, `product.whole_unit_sold` (histórico), `product.delete`, `category.create`, `sale.create`, `sale.delete`, `import.dry_run`, `import.commit`, `import.cancel`, `label.print`, `receipt.print`.

**`schema_migrations`** — `name`, `applied_at`.

### 4.3 Objetos solo de API (no son tablas)
`ProductInput` (salida unificada de `validateProductInput` usada por carga manual, edición y Excel) · Etiqueta (se arma al vuelo) · Informe dry-run · Sesión (access JWT 15 min en memoria del front + refresh JWT 7 días en cookie `httpOnly; SameSite=Strict; path=/api/v1/auth`).

---

## 5. Frontend

**Rutas** (`App.tsx`, controladas por **feature flags** en `features.ts`): `/login` pública; bajo `Layout` (guard de sesión): `/` Panel principal, `/ventas`, `/productos`; `*` → redirige a home.

**Feature flags actuales:** `dashboard: true`, `ventas: true`, `productos: true`, `busquedaGlobal: false` (hay un input previsto pero oculto).

**Layout:** sidebar fija 248 px (bosque) con marca "Don Antonio / FIAMBRES Y ALMACÉN", navegación y pie "Amor de familia."; topbar con botón *Salir*; **botón flotante "+"** (AddMenu) en todas las pantallas internas.

### Pantallas y componentes
| Pantalla / componente | Qué hace | API que usa |
|---|---|---|
| **Login** | Usuario/clave → guarda access token en memoria. | `POST /auth/login` |
| **Dashboard** (`/`) | KPIs 30 días (total vendido, cantidad de ventas, ticket promedio), gráfico de barras diario en SVG propio (tooltip por barra), ranking top 5 por facturación con barra de progreso, botón *Exportar historial completo (Excel)*. Se recarga al evento `ventas-cambiaron`. | `GET /sales/stats`, `GET /sales/export` |
| **Productos** (`/productos`) | Grilla de tarjetas paginada (24), búsqueda con debounce 300 ms (nombre sin tildes o código prefijo), *Seleccionar varios* + eliminar con confirmación, por tarjeta: botones de ícono **Editar** (lápiz) y **Eliminar** (tacho). Muestra precio según forma (unidad / `/kg` / `100 gr · 100 gr desde 250 gr`), stock, categoría, tipo, último ingreso, etiqueta "Oferta". | `GET /products`, `DELETE /products` |
| **Ventas** (`/ventas`) | Tabla paginada (20) de ventas (id, fecha, productos×cantidad, precio c/u, total, forma de pago, pago/vuelto), **Nueva venta**, **Eliminar** con reconfirmación (si hay unitarios, se elige devolver o no las unidades al stock). | `GET /sales`, `POST /sales`, `DELETE /sales/:id` |
| **SaleFormModal** | Carrito con autocompletado; unitario → cantidad ≤ stock; pesable → gramos (100–50.000) con precio calculado por el **backend** vía `labels/preview` (única fuente del cálculo); forma de pago; efectivo → "Paga con" y vuelto en vivo. | `GET /products/suggest`, `POST /labels/preview`, `POST /sales` |
| **ProductFormModal** | Tres modos: **alta**, **sumar stock** (se elige un existente del autocompletado → `POST /products` con `codigo`) y **edición** (PATCH + ajuste de stock si se desbloquea el campo, que arranca bloqueado). Campos de precio dinámicos según tipo/categoría; alta de categoría inline (*+ Nueva categoría*). | `POST /products`, `PATCH /products/:codigo`, `PATCH …/stock`, `GET/POST /categories` |
| **ImportModal** | Flujo de 3 fases: elegir `.xlsx` (con *Descargar plantilla*) → informe del dry-run (filas, nuevos, existentes, unidades; errores bloqueantes y advertencias) → *Continuar* (commit) → resumen. Cancelar descarta el lote. | `GET …/template`, `POST …/dry-run`, `POST …/:batchId/commit`, `DELETE …/:batchId` |
| **LabelModal** | Elige producto por código o nombre; pesable pide gramos; muestra valor, precio/kg y **vista previa SVG** de la etiqueta; *Imprimir etiqueta*. | `POST /labels/preview`, `POST /labels` |
| **Modal, PageHead, SuggestionList** | UI compartida. |  |
| **hooks** `useProductSuggestions` (debounce 250 ms, descarta respuestas viejas), `useCategories`. |  |  |

### Patrones del frontend
- **Cliente HTTP** (`api/client.ts`): agrega `Authorization: Bearer`; ante **401** hace **un solo refresh en vuelo** (`POST /auth/refresh`) y reintenta; si falla dispara `onSessionLost` → login. Errores → `ApiError{status, code, message, details}`.
- **Access token solo en memoria**; al recargar la página se recupera con la cookie de refresh (`AuthContext`, estado `loading`).
- **Bus de eventos global** vía `window.dispatchEvent`: `productos-cambiaron` y `ventas-cambiaron` → cualquier pantalla se recarga sin estado compartido. (La venta notifica ambos porque mueve stock.)
- **El front no calcula precios de pesables**: pide siempre al backend (evita divergencias con la etiqueta impresa).

---

## 6. API REST (`/api/v1`)

Todo requiere `Authorization: Bearer <accessToken>` **salvo** `/auth/login`, `/auth/refresh`, `/auth/logout` y `GET /health`. Respuesta de error uniforme: `{ "error": { "code", "message", "details?" } }`.

### Auth (`/auth`)
| Método y ruta | Descripción |
|---|---|
| `POST /auth/login {username,password}` | Verifica argon2id (siempre, aun con usuario inexistente, para no filtrar por tiempo). Devuelve `{accessToken, expiresIn}` + cookie refresh. **5/min**. |
| `POST /auth/refresh` | Con cookie, emite access nuevo y rota cookie. |
| `POST /auth/logout` | Borra cookie (204). |
| `GET /auth/me` | `{username}`. |

### Categorías
| `GET /categories` → `{items:[{id,nombre,tramos}]}` · `POST /categories {nombre}` → 201 (409 `DUPLICATE_CATEGORY`). |

### Productos
| Ruta | Descripción |
|---|---|
| `POST /products` | Sin `codigo` → crea (código autogenerado). Con `codigo` → actualiza catálogo y **suma** `cantidad` al stock. Respuesta `{codigo, accion: created\|stock_added\|updated, stock}`. Registra ingreso en el libro con distribuidor y costo. |
| `GET /products?q&limit&offset` | Activos, orden alfabético, paginado (≤200). Incluye `ultimo_ingreso`. |
| `POST /products/price-preview` | Precio sugerido (calculadora) a partir de costo, peso de pieza, merma y %. No escribe. |
| `GET /products/suggest?q` | Autocompletado, máx. 10, primero los que **empiezan** con el texto. |
| `PATCH /products/:codigo` | Edita catálogo (no stock ni código). Si cambia la "forma" del precio, hay que enviar los precios nuevos. |
| `PATCH /products/:codigo/stock {stock}` | Ajuste manual (unitarios y pesables), valor absoluto. Movimiento `adjustment`. |
| `DELETE /products {codes[1..500]}` | Borrado lógico; inexistentes → `warnings`. |

### Carga masiva (`/imports/products`)
`GET /template` (descarga `plantilla-productos.xlsx`) · `POST /dry-run` (multipart `file`; **no guarda productos**; crea lote solo si no hay errores) · `POST /:batchId/commit` (transacción única, idempotente) · `DELETE /:batchId`.

### Etiquetas (`/labels`, 30/min)
`POST /labels/preview {codigo?|nombre?, peso_g?}` → `{codigo,nombre,tipo,peso_g,precio,precio_kg,svg}` · `POST /labels` → calcula, imprime y audita (502 `PRINTER_ERROR` si falla).

### Ventas (`/sales`)
`POST /sales {items:[{codigo,cantidad}], forma_pago, pago_cliente?}` · `GET /sales?limit&offset` · `DELETE /sales/:id?devolver_stock=` · `GET /sales/stats` · `GET /sales/export`. **No existe PATCH/PUT**: las ventas no se editan.

### Salud
`GET /health` → `{status:"ok", db:"up"}`.

### Límites
600 req/min/IP global · 5 login/min · 30 etiquetas/min · Excel 2 MB y 5.000 filas · JSON 256 KB · ≤100 ítems por venta · peso 100 g–50 kg · cantidad ≤1.000.000 · precio ≤ 9.999.999,99.

### Códigos de error principales
`VALIDATION` 400 · `UNAUTHORIZED`/`INVALID_CREDENTIALS` 401 · `NOT_FOUND` 404 · `DUPLICATE_PRODUCT`/`DUPLICATE_CATEGORY`/`DATA_CHANGED`/`ALREADY_COMMITTED`/`BATCH_CANCELLED`/`BATCH_NOT_PENDING` 409 · `BATCH_EXPIRED` 410 · `PAYLOAD_TOO_LARGE` 413 · `UNSUPPORTED_FILE` 415 · `AMBIGUOUS_PRODUCT`/`INSUFFICIENT_STOCK`/`MISSING_COLUMN`/`EMPTY_FILE`/`TOO_MANY_ROWS`/`TOO_LARGE_UNCOMPRESSED`/`PARSE_FAILED` 422 · `RATE_LIMITED` 429 · `PRINTER_ERROR` 502 · `INTERNAL` 500.

---

## 7. Flujos principales (secuencias)

### 7.1 Login y sesión
1. Front `POST /auth/login` → backend verifica argon2id → devuelve access JWT (15 min) y setea cookie refresh (7 d, httpOnly).
2. Access token en memoria del front. Cada request lleva `Bearer`.
3. 401 → `POST /auth/refresh` (uno solo en vuelo) → reintenta; si falla → pantalla de login.
4. Recarga de página → `AuthContext` llama a refresh para recuperar sesión.

### 7.2 Cargar un producto / sumar stock (manual)
Formulario → (autocompletado sugiere existentes) → si elige uno: `POST /products` con `codigo` ⇒ actualiza datos + suma stock; si no: crea producto nuevo `P-000123`. Todo en una transacción: valida → insert/update producto → upsert distribuidor → insert `stock_entries(source=manual)` → audit. Duplicado nombre+marca (no oferta) → 409.

### 7.3 Carga masiva por Excel (2 pasos)
1. **Dry-run**: `inspectXlsxZip` (firma, estructura, macros, rutas sospechosas, tamaño descomprimido declarado, anti zip-bomb) → **worker thread** (≤384 MB, timeout 30 s) lee celdas → validación fila por fila (misma `validateProductInput`) → asigna código por coincidencia nombre+marca si falta → detecta códigos repetidos en archivo (error), existentes (aviso), reactivación de eliminados (aviso), duplicados nombre+marca (error) → si **no hay errores** guarda `import_batches(pending, 30 min)` y devuelve `batchId`.
2. **Commit**: reclama el lote con `UPDATE … WHERE status='pending' AND expires_at>now()` (idempotente/exclusivo) → genera códigos libres de la secuencia → **reclasifica contra el estado actual** (409 `DATA_CHANGED` si cambió) → `INSERT`/`UPDATE` masivos vía `unnest` → ingresos de stock `source=import` → audit.
Plantilla: hoja `Productos` (13 columnas: `codigo, nombre, marca, categoria, tipo, descripcion, precio, precio_100g, precio_250g, costo, cantidad, distribuidor, es_oferta`), listas desplegables (categorías desde hoja oculta `Listas`), hoja `Instrucciones`. Precios que no corresponden se **ignoran** en Excel (a diferencia de la carga manual, que los rechaza).

### 7.4 Etiqueta
Elegir producto → (pesable: gramos) → `POST /labels/preview` devuelve cálculo + **SVG** (mismo `layoutLabel` que el TSPL) → `POST /labels` → `buildLabelTspl` (latin1, CODEPAGE 1252, texto sanitizado contra inyección TSPL) → `Printer.print` → audit `label.print`.

### 7.5 Registrar una venta
`POST /sales` en **una transacción**: valida forma → bloquea productos `FOR UPDATE` **en orden de código** (evita interbloqueos) → por línea: pesable → valida 100–50.000 g; unitario → valida `cantidad ≤ stock` (422 `INSUFFICIENT_STOCK`) → calcula precio **vigente** con `priceLine` (centavos) → efectivo: valida pago ≥ total y calcula vuelto → inserta `sales` + `sale_items` (snapshots) → **solo para unitarios**: movimiento `sale` (−cantidad) y baja de stock → audit `sale.create`.

### 7.6 Borrar una venta
Reconfirmación en el front (devolver o no al stock) → `DELETE /sales/:id?devolver_stock=`: bloquea venta → si se devuelve (por defecto), por cada línea **unitaria** inserta `sale_reversal` (+) y suma stock (aunque el producto esté eliminado) → `deleted_at` → audit. Pesables no se tocan.

### 7.7 Dashboard
`GET /sales/stats`: toma "hoy" en hora de Buenos Aires, ventana de 30 días con ceros en días sin ventas, total, cantidad, ticket promedio, serie de 30 puntos y top 5 por facturación (`GROUP BY product_id, kind`).

---

## 8. Reglas de negocio (la parte que más importa)

### 8.1 Precio según **tipo × categoría**
| Tipo | Categoría | Campos de precio | Cómo se cobra |
|---|---|---|---|
| unitario | cualquiera | `precio` | por unidad |
| pesable | **con `tramos`** (hoy solo **Fiambres**) | `precio_100g` + `precio_250g` (y **no** `precio`) | por **tramos**: peso < 250 g → `precio_100g/100 × peso`; peso ≥ 250 g → `precio_250g/100 × peso` (los dos precios son por 100 g); precio/kg = `p100×10` o `p250×10` |
| pesable | sin `tramos` (todas las demás) | `precio` = **precio por kilo** | `precio × peso / 1000` |

- Cálculo en **centavos enteros**, redondeo al centavo (`domain/labelPrice.ts`). Peso válido **100 g – 50 kg**.
- Si cambia tipo o forma de cobro al editar, **se descartan los precios viejos** y hay que enviar los nuevos (un precio por unidad ≠ uno por kilo).
- Una categoría nueva siempre nace `tramos=false` (sus pesables van por kilo).

### 8.2 Unicidad
- Productos activos **no oferta**: `nombre+marca` normalizados únicos (índice parcial). Las **ofertas** pueden repetir; no hay vínculo explícito oferta→producto base.
- `code` único siempre. Un eliminado puede **reactivarse** vía Excel con su código.
- `normalizeKey`: minúsculas, sin tildes, **conserva la ñ**, espacios colapsados.

### 8.3 Stock
- `products.stock` es entero y **siempre igual a la suma de `delta`** del libro.
- **Unitarios**: suben con ingresos (manual/import), bajan con ventas, vuelven con borrado de venta y admiten **ajuste manual** (edición).
- **Pesables**: el stock cuenta **piezas/unidades** (no gramos). **Las ventas por peso NO descuentan stock.** Solo cambia con ingresos o **ajuste manual** (edición).
- ⚠️ La documentación dice "fiambres no descuentan stock"; **en el código es para todo producto `pesable`** (cualquier categoría).

### 8.4 Ventas
- Sin facturación ni tickets/PDF. Id `V-000123`. No editables; borrado lógico con devolución de stock de unitarios.
- Formas de pago: efectivo (con pago y vuelto), transferencia, débito.
- Precios congelados en la línea.

### 8.5 Validación de texto
Sin caracteres de control; puede empezar con `= + - @` (se guarda como texto; el export de ventas antepone `'` y el de productos lo conserva idéntico para reimportar). Longitudes: nombre 120, marca 80, descripción 500, categoría 40, distribuidor 80.

### 8.6 Seguridad
argon2id · JWT HS256 (verificación con algoritmos fijados, `typ` access/refresh, `sub` = admin) · cookie httpOnly+SameSite=Strict(+Secure en prod salvo `COOKIE_SECURE=false` por HTTP local) · helmet · CORS por lista · rate limit global y de login · logs con redacción de `authorization`/`cookie`/`password` · errores 500 sin detalle al cliente · TSPL sanitizado · SVG escapado y mostrado como `<img>` data-URI · defensa en profundidad para Excel (zipcheck + worker con límites + 5.000 filas/2 MB) · SQL siempre parametrizado (LIKE con escape).

---

## 9. Impresión de etiquetas (detalle técnico)

- Hardware: **SCH-370B**, etiqueta **54 × 43 mm**, 203 dpi (432 × 344 puntos). Comandos: `SIZE 54 mm,43 mm · GAP 5 mm,0 mm · SPEED 5 · DENSITY 7 · DIRECTION 1 · CODEPAGE 1252 · CLS · TEXT… · PRINT 1,1`.
- Contenido (de arriba abajo): nombre (hasta 2 líneas, 25 columnas) · marca · "Peso: X" (pesables) · **precio total** (fuente grande) · "Precio x kg" (pesables) · fecha/hora BA · "Cod: …". El alto sobrante se reparte entre separaciones y se centra verticalmente.
- **Un solo `layoutLabel`** alimenta TSPL (impresión) y SVG (vista previa) → no se desfasan.
- Drivers (`PRINTER_DRIVER`): `windows` (RAW al spooler vía PowerShell con `-EncodedCommand`; nombre y archivo por variables de entorno, nunca interpolados), `tcp` (host:9100), `none` (desarrollo/tests).

---

## 10. Despliegue y operación

### 10.1 Producción actual: PC del local (Windows, sin nube)
- Entrega: `DonAntonio.zip` generado con `git archive` del commit a publicar (no incluye `node_modules`, `.env` ni datos).
- Requisitos: Node 24 LTS, PostgreSQL 17 (con Command Line Tools), driver de la SCH-370B.
- `1_INSTALAR.bat` → `instalar.ps1`: verifica Node/PG, crea rol y base `donantonio`, pide clave de admin (≥12 chars) y genera hash argon2id, detecta impresora, `npm ci` + `npm run build` (front), escribe `backend/.env` (`NODE_ENV=production`, `HOST=127.0.0.1`, `JWT_SECRET` aleatorio, `FRONTEND_DIST`, `COOKIE_SECURE=false`…), corre migraciones, crea ícono en Escritorio y opcionalmente autoarranque.
- `2_INICIAR_DON_ANTONIO.bat` → `iniciar.ps1`: arranca `tsx src/server.ts` escribiendo a `logs/servidor.log`, abre el navegador en `http://localhost:3000` (cerrar la ventana negra apaga el sistema).
- `3_COPIA_DE_SEGURIDAD.bat` → `pg_dump` a `copias_de_seguridad/` (conserva 30). Restauración con `pg_restore`.
- Actualización: reemplazar archivos conservando `backend\.env`, `copias_de_seguridad`, `logs`, y correr de nuevo el instalador.
- Acceso desde celular: opcional cambiando `HOST=0.0.0.0` (firewall solo redes privadas).

### 10.2 Desarrollo
Node 24 + Docker (solo para Postgres 17 en `localhost:55432`). `backend: npm run dev` (:3000) · `frontend: npm run dev` (:5173, proxy `/api`). Tests: `npm test`, `npm run test:perf`, `npm run typecheck`.

### 10.3 Nube (en ramas, **no integrado a `prod`/`main`**)
- **`feat/infra`** (1 commit, 54 archivos, ~3.100 líneas): **Terraform en Oracle Cloud (OCI) Always Free**, región `sa-santiago-1`. Módulos: `network`, `compute` (VM web ARM A1), `database` (**2.ª VM A1 privada con PostgreSQL**), `bastion` (acceso admin sin IP pública), `dns` (`www.<dominio>`), `deploy`, `data_protection` (backups), `guardrails` (budget US$1, quotas anti-cobro, alarmas). Scripts locales (`offsite-backup.ps1`, `restore-local.ps1`, `run-local.ps1`, nginx/compose local). Decisiones documentadas en `infra/docs/arquitectura.md`: DB en VM propia (descartadas Autonomous DB y DB en la PC del local), **3 copias de backup** (dump cifrado con GPG público del dueño → Object Storage; snapshots semanales; pull a la PC del local con verificación SHA-256), RPO 24 h / RTO < 1 h. Prevé volumen de **tickets/fotos** (≈50 KB/ticket) → funcionalidades aún no implementadas.
- **`feat/cicd-config`** (1 commit): GitHub Actions `deploy-backend.yml` (build multi-arch → `ghcr.io` + tarball arm64 al bucket de releases) y `deploy-frontend.yml` (build Node 22 → release al bucket con puntero `current`), ambos en push a `main`.
- En el árbol de trabajo hay una carpeta `infra/terraform` con `terraform.tfvars` y providers descargados (ignorados por git) pero **módulos vacíos**: es un residuo local de esa rama.
- Ramas: `main` (origen de PRs), **`prod`** (checkout actual; contiene `main` + flags/arreglos de producción), `feat/infra`, `feat/cicd-config`.

---

## 11. Testing

~**254 casos** con Vitest (`backend/test`): `unit/` (clasificación de filas, parser Excel, precio de etiqueta, migraciones 002 y 004, normalización, ventas, TSPL, validación) · `integration/` (auth, categorías, frontend estático, health, imports, labels, products, sales) con **PGlite** y servidor Fastify inyectado · `security/` (seguridad general y de imports) · `perf/` (escribe `perf-report.md`; fuera de `npm test`). Helpers: app, auth, db, pglite, reset, upload, xlsx. **No hay tests de frontend** ni CI activo en `prod`.

---

## 12. Estado de implementación

| Área | Estado | Notas |
|---|---|---|
| Login único admin + refresh | ✅ | Sin tabla de usuarios ni roles. |
| Catálogo de productos (alta, edición, borrado lógico, búsqueda, paginado) | ✅ | |
| Categorías (listar/crear) | ✅ API y alta inline en formulario | ⚠️ No hay pantalla de gestión; el subtítulo de Productos dice "Catálogo, categorías y productos destacados" pero no hay filtros por categoría ni destacados. |
| Carga masiva Excel (dry-run + commit, plantilla) | ✅ | |
| Libro de stock inmutable + auditoría | ✅ | |
| Etiquetas térmicas + vista previa | ✅ | Pendiente calibrar posiciones con impresora real (constantes en `printing/tspl.ts`). |
| Ventas manuales (carrito, pagos, vuelto, borrado con devolución) | ✅ | Sin ticket/factura/PDF. |
| Dashboard | 🟡 Parcial | Solo últimos 30 días + top 5 + export. **Falta** comparativa con mes anterior, filtro semana/mes/año del ranking, slider de destacados. |
| Instalador/backup Windows | ✅ | |
| Pantalla de **Ingresos de stock** (historial) | ❌ | Los datos se guardan en `stock_entries`, no hay pantalla ni endpoint de listado. |
| **Buscador global** (topbar) | ❌ | Flag `busquedaGlobal=false`; input oculto. |
| **Tickets / factura / PDF**, foto del ticket | ❌ | Mencionado en requisitos; Terraform ya prevé almacenamiento. |
| **Foto de producto**, **productos destacados/fijados** | ❌ | |
| **Distribuidores** como pantalla/CRUD | ❌ | Existe la tabla y se autocrea; sin API de listado. |
| Umbral de **stock bajo / agotado** | ❌ | Pendiente de definir con el cliente (el mock tenía chip "Bajo/Normal"). |
| Unidades de medida más allá de unidad/peso (frascos, etc.) | ❌ | |
| Multiusuario / roles | ❌ | |
| CI/CD y nube | 🟡 | Solo en ramas `feat/*`, sin mergear. |
| Tests de frontend | ❌ | |

### ⚠️ Discrepancias documentación ↔ código a tener en cuenta
1. **Ventas por peso y stock:** docs dicen "fiambres no descuentan stock"; el código aplica a **todo pesable**.
2. En `docs/modelo-de-datos.md` falta `category.create` en la lista de acciones de auditoría.
3. `CONTEXTO_PROYECTO.md` conserva diseño inicial (entidades sugeridas, endpoints) **anterior** a la implementación; la fuente de verdad del modelo es `modelo-de-datos.md` + las migraciones.
4. El mock de Figma tenía 4 pantallas (Panel, Ventas, **Ingresos de stock**, Productos); se implementaron 3 (sin Ingresos).
5. En la carga manual los precios que no corresponden se **rechazan** (400), en el Excel se **descartan en silencio**.

---

## 13. Pendientes abiertos con el cliente (de `CONTEXTO_PROYECTO.md` §9)
Ventas: ¿POS dentro de la app o importadas? (hoy: POS manual) · ¿ticket/factura generado por el sistema o archivo subido? · roles/autenticación múltiple · stock negativo (hoy: se bloquea en unitarios) · unidades de medida y decimales · umbral de stock bajo · categorías (ya existen) · semántica de **ofertas** (hoy: producto duplicado con otro precio, sin vínculo al base) · responsive/móvil (hoy solo escritorio; acceso móvil opcional por WiFi) · margen/ganancia (el costo vive en el libro de stock y en `cost_price`).


### Riesgos y pendientes: costo opcional (`precio_costo` puede ser NULL)
- **Riesgo:** como `precio_costo` puede ser NULL, cualquier consumidor (frontend, reportes, futuros cálculos de margen/ganancia/totales) que haga aritmética con él debe tratar el null explícitamente; si no, dará NaN o 0 y falsearía resultados. Hoy el frontend solo usa el campo en el formulario de producto y en los tipos (`frontend/src/api/products.ts`), por lo que no hay impacto actual.
- **Edición:** un producto sin costo se precarga vacío (conserva); para borrar un costo hay que escribir `-`.
- **Pendiente (baja prioridad):** no hay test automatizado de la validación de la celda `costo` de la plantilla Excel (`template.ts`), ni tests de frontend.

---

## 14. Mapa de archivos (dónde está cada cosa)

```
backend/
  src/
    server.ts            arranque (config → db → migrate → app → listen)
    app.ts               ensambla Fastify, plugins de seguridad y módulos
    config.ts            variables de entorno validadas
    errors.ts            AppError + handler global + fallback SPA
    frontend.ts          sirve el build del front (@fastify/static)
    auth/                guard.ts (Bearer), hash-cli.ts (genera hash argon2id)
    db/                  db.ts (interfaz), pg.ts, migrate.ts, migrate-cli.ts, errors.ts, migrations/001..004
    domain/              reglas PURAS: validation, categories, labelPrice, sales, classify, normalize
    modules/
      auth/routes.ts · categories/{routes,service,repo} · products/{routes,service,repo}
      imports/{routes,service} · labels/{routes,service} · sales/{routes,service,repo}
      common/audit.ts
    excel/               parse.ts, worker.mjs, zipcheck.ts, template.ts, errors.ts
    printing/            printer.ts (windows|tcp|none), tspl.ts (etiqueta: layout + TSPL + SVG), receipt.ts (comprobante de venta)
    http/schemas.ts      JSON schemas compartidos
  test/                  unit · integration · security · perf · helpers
frontend/src/
  App.tsx · main.tsx · features.ts · index.css
  auth/AuthContext.tsx · api/{client,products,categories,labels,sales}.ts
  pages/{Login,Dashboard,Productos,Ventas}.tsx
  components/{Layout,AddMenu,Modal,PageHead,SuggestionList,ProductFormModal,ImportModal,LabelModal,SaleFormModal}.tsx
  hooks/{useCategories,useProductSuggestions}.ts · utils/{apiErrors,format}.ts
despliegue/              1_INSTALAR.bat · 2_INICIAR… · 3_COPIA… · scripts/*.ps1 · GUIA-INSTALACION.md
docs/                    README, api, modelo-de-datos, frontend, backend/*, carga-productos, etiquetas, context, CONTEXTO_PROYECTO, Tutorial PDF
infra/ (solo en feat/infra)   terraform/ modules/{network,compute,database,bastion,dns,deploy,data_protection,guardrails} · scripts/ · docs/arquitectura.md
.github/workflows/ (solo en feat/cicd-config)   deploy-backend.yml · deploy-frontend.yml
```

---

## 15. Grafo de conexiones (para dibujar el diagrama)

**Nodos:** Navegador/SPA · Layout+AddMenu · Dashboard · Productos · Ventas · Login · ProductFormModal · ImportModal · LabelModal · SaleFormModal · api/client · AuthContext · Fastify app · auth · categories · products · imports · labels · sales · domain/* · excel (zipcheck/worker/template) · printing (tspl/printer) · audit · PostgreSQL (9 tablas) · Impresora SCH-370B · Windows spooler · Instalador .bat/.ps1 · (nube: OCI VM web, VM DB, Object Storage, Bastion, GitHub Actions).

**Aristas principales:**
- `Login → AuthContext → api/client → auth` · `api/client ⟲ refresh` (reintento en 401).
- `Dashboard → sales/stats, sales/export` · `Productos → products(list/delete)` · `Ventas → sales(list/delete)`.
- `AddMenu → {ProductFormModal, ImportModal, LabelModal}` · `Ventas → SaleFormModal`.
- `ProductFormModal → products(create/patch/stock), categories` · `ImportModal → imports(template/dry-run/commit/cancel)` · `LabelModal → products/suggest, labels(preview/print)` · `SaleFormModal → products/suggest, labels/preview (precio de pesables), sales(create)`.
- `products/imports/sales/categories → domain/validation, domain/categories` · `labels, sales → domain/labelPrice` · `imports → domain/classify, excel/*` · `labels → printing/tspl → printing/printer → Windows spooler → SCH-370B` · `sales → printing/receipt → printing/printer`.
- `products/imports/sales/labels/categories → audit → audit_log`.
- `products ↔ stock_entries ↔ distributors` · `sales → sale_items → products` (y movimiento `sale` en `stock_entries` para unitarios) · `imports → import_batches`.
- Eventos de UI (no HTTP): `productos-cambiaron`, `ventas-cambiaron` (window events) conectan modales ↔ listados.
- Operación: `1_INSTALAR → (psql, npm ci, build, .env, migrate, atajos)` · `2_INICIAR → server.ts + navegador` · `3_COPIA → pg_dump`.
