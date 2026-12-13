# Backend — Don Antonio

API interna (monolito) para la carga, edición y eliminación de productos y la carga masiva de stock por Excel.
Node + **Fastify** + TypeScript, **PostgreSQL**. Requisitos de negocio: [`docs/carga-productos.md`](../docs/carga-productos.md).

## Levantarlo en local

```powershell
cd backend
npm install
docker compose up -d db                 # Postgres 17 en localhost:55432
copy .env.example .env                  # y completar JWT_SECRET y ADMIN_PASSWORD_HASH
npx tsx src/auth/hash-cli.ts "<clave de 12+ caracteres>"   # genera ADMIN_PASSWORD_HASH (argon2id)
npm run dev                             # aplica migraciones al iniciar y escucha en :3000
```

Variables (ver `.env.example`): `DATABASE_URL`, `JWT_SECRET` (≥32 caracteres), `CORS_ORIGINS`, `ADMIN_USERNAME`,
`ADMIN_PASSWORD_HASH`, `IMPORT_MAX_ROWS` (5000), `IMPORT_MAX_FILE_BYTES` (2 MB), `RATE_LIMIT_MAX`, `LOGIN_RATE_LIMIT_MAX`.
Para migrar a Oracle (Postgres autogestionado en la VM) alcanza con cambiar `DATABASE_URL`.

## Tests (TDD)

```powershell
npm test                    # unit + integración + seguridad. Sin Docker usa PGlite (Postgres en memoria)
$env:TEST_DATABASE_URL="postgres://donantonio:donantonio@localhost:55432/donantonio"; npm test   # contra Postgres real
npm run test:perf           # presupuestos de rendimiento; escribe perf-report.md
npm run typecheck
```

## API (`/api/v1`, todo salvo login/refresh/logout requiere `Authorization: Bearer <accessToken>`)

| Método y ruta | Descripción |
|---|---|
| `POST /auth/login` · `/auth/refresh` · `/auth/logout` | Admin único. Access token 15 min; refresh en cookie `httpOnly`, `SameSite=Strict` |
| `POST /products` | Carga manual. **Sin `codigo`**: crea el producto (código autogenerado `P-000123`). **Con `codigo`** (elegido del autocompletado): actualiza los datos y **suma** `cantidad` al stock. → `{codigo, accion: created\|stock_added\|updated, stock}` |
| `GET /products?q=&limit=&offset=` | Listado paginado de productos activos (orden por nombre; `limit` 1–200, default 50) → `{items[], total}`; cada ítem incluye `ultimo_ingreso` |
| `GET /products/suggest?q=` | Autocompletado por nombre (sin tildes/mayúsculas) o código, máx. 10, con datos para precargar el formulario |
| `PATCH /products/:codigo` | Edita los campos del catálogo (no `stock` ni `codigo`) |
| `PATCH /products/:codigo/stock` | Ajuste manual de stock `{stock}`. **Solo pesables**; unitarios → 422 |
| `DELETE /products` `{codes:[…]}` | Borrado lógico, máx. 500. Códigos inexistentes → `warnings` |
| `POST /imports/products/dry-run` | Multipart (`file`, `.xlsx`). Valida sin escribir productos → `{batchId, canContinue, summary, errors[], warnings[]}` |
| `POST /imports/products/:batchId/commit` | Aplica el lote validado (no relee el archivo). Idempotente |
| `DELETE /imports/products/:batchId` | Cancela el lote |
| `GET /imports/products/template` | Plantilla Excel |
| `POST /labels/preview` · `POST /labels` | Etiqueta de precio `{codigo?, nombre?, peso_g?}`: preview calcula; el segundo imprime en la SCH-370B. Ver [`docs/etiquetas.md`](../docs/etiquetas.md) |
| `GET /health` | Liveness + DB |

Campos de un producto: `codigo, nombre, marca, tipo (pesable|unitario), precio (unitario), precio_100g y precio_250g (pesable),
precio_costo, cantidad (entero ≥ 0), distribuidor?, es_oferta?`. Errores: `{error:{code, message, details?}}` con los mensajes
`Falta cargar el siguiente dato: 'x'.` / `El valor cargado en 'x' es incorrecto.`

### Carga masiva
Columnas obligatorias: `nombre, marca, tipo, precio, precio_100g, precio_250g, costo, cantidad` (opcionales `codigo, distribuidor, es_oferta`). `costo` se guarda como `precio_costo` (también se acepta ese encabezado).
- **Tipo y precios:** `tipo` es `Pesable` o `Unitario` (lista desplegable en la plantilla). Si el producto es pesable se **ignora** `precio` y se usan `precio_100g`/`precio_250g`; si es unitario se **ignoran** `precio_100g`/`precio_250g` y se usa `precio`. Los valores sobrantes no generan error.
- Las filas precargadas de la plantilla (solo `tipo` elegido y `es_oferta` en FALSE) no cuentan como datos.
- **`codigo` es opcional.** Sin código: si nombre+marca (no oferta) ya existen, se modifica ese producto y el warning `MATCHED_BY_NAME` informa su código; si no existen, se crea uno nuevo con código generado. Con código: si existe, warning `EXISTING_CODE` indicando qué producto se modificará; si no existe, se crea con ese código.
- **Warning** (se puede continuar): lo anterior, o código de un producto eliminado (se reactiva). En ambos casos se actualizan los datos y se suma la cantidad.
- **Error** (bloquea; no se crea lote): valores mal cargados (con fila, código y campo), códigos repetidos en el archivo, mismo nombre+marca repetido (salvo ofertas) o que ya pertenece a otro producto.
- Archivos: solo `.xlsx` (→ 415 si no), máx. `IMPORT_MAX_FILE_BYTES` (→ 413) y `IMPORT_MAX_ROWS` (→ 422). El lote vive 30 min.
- El commit **reclasifica contra el estado actual de la DB** y corre en una transacción: si los datos cambiaron de forma conflictiva responde 409 `DATA_CHANGED` sin aplicar nada.

## Decisiones de diseño
- `stock_entries` es un libro inmutable; `products.stock` se mantiene en la misma transacción (`stock == SUM(delta)`, verificado en tests).
- Dinero en `NUMERIC(12,2)`, nunca `float`. Fechas `timestamptz`.
- Borrado lógico (`deleted_at`) para no romper historial; nombre+marca únicos entre productos activos que no sean oferta.
- El Excel se parsea en un `worker_thread` con memoria acotada y timeout; antes se inspecciona el ZIP sin descomprimir (zip bomb, macros, zip-slip, estructura).
- Admin único configurado por entorno (no hay tabla de usuarios todavía).

## Seguridad: cubierto y pendiente
Cubierto con tests: JWT (alg fijo, exp, typ), rate limit (login y global), helmet, CORS con allowlist, límites de body/archivo, validación estricta
(sin coerción ni campos extra), SQL parametrizado, zip bomb/XXE/macros/formulas, errores y logs sin filtraciones.

Pendiente / fuera de este código:
- **TLS y WAF** delante de la API (reverse proxy en la VM de Oracle + Cloudflare u OCI WAF). Si hay proxy, configurar `trustProxy` para que el rate limit use la IP real.
- Los refresh tokens son stateless (no se pueden revocar antes de vencer); si hace falta, guardar `jti` en DB.
- `npm audit` reporta vulnerabilidades transitivas de `exceljs` (`unzipper`, `uuid`, `rimraf`); las rutas afectadas (extracción a disco, streaming) **no se usan**, pero conviene evaluar otra librería de lectura de xlsx más adelante.
- Backups: `pg_dump` programado hacia Object Storage al migrar a Oracle.

## Rendimiento medido (Windows local, Postgres 17 en Docker, 5000 filas)
Ver `perf-report.md` tras `npm run test:perf`. Última medición: dry-run ≈ 2,3 s (lag del event loop 51 ms gracias al worker),
commit ≈ 0,8 s, autocompletado p95 ≈ 6 ms, carga manual ≈ 9 ms. El límite de 5000 filas / 2 MB es provisorio hasta definirlo con infra/datos.
