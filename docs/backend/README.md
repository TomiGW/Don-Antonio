# Backend — mapa del código

API en **Node 24 + Fastify 5 + TypeScript**, con **PostgreSQL** (`pg`). Corre directamente con `tsx` (no hay paso de compilación). Contrato de la API: [`../api.md`](../api.md). Datos: [`../modelo-de-datos.md`](../modelo-de-datos.md).

## Capas
```
HTTP ─▶ routes.ts ─▶ service.ts ─▶ repo.ts / SQL ─▶ PostgreSQL
         valida la     reglas de      solo consultas
         forma del     negocio y
         pedido        transacciones
```
- **`routes.ts`** declara la ruta con su schema JSON (qué campos y de qué forma se aceptan). No tiene lógica de negocio.
- **`service.ts`** decide qué hacer: valida datos, abre la transacción, llama al repo, registra la auditoría y lanza errores de negocio (`AppError`).
- **`repo.ts`** contiene SQL reutilizable. (Solo `products` tiene repo propio; `imports` tiene su SQL masivo dentro de su service porque es específico de ese flujo.)
- **`domain/`** son funciones puras (sin base ni HTTP): validación, normalización, precios, clasificación. Son lo más fácil de probar y se usan desde varios módulos.

## Recorrido de una request (ejemplo: `POST /api/v1/products`)
1. `app.ts` ya registró helmet, CORS, cookies, JWT y el rate limit.
2. `modules/products/routes.ts`: el hook `requireAuth` exige el access token **antes** de validar el cuerpo; después Fastify valida el schema.
3. `service.manualLoad` → `domain/validation.validateProductInput` normaliza y valida; si falla, 400 con detalle por campo.
4. Una transacción (`db.tx`): inserta/actualiza el producto (`repo`), registra el ingreso en `stock_entries`, anota en `audit_log`.
5. Si la base rechaza por nombre+marca repetidos (`23505`), se traduce a 409 `DUPLICATE_PRODUCT`.
6. Cualquier `AppError` sale con su código y mensaje; cualquier otro error es un 500 genérico (`errors.ts`).

## Carpetas de `backend/src`
| Ruta | Rol | Documento |
|---|---|---|
| `server.ts`, `app.ts`, `config.ts`, `errors.ts`, `frontend.ts` | Arranque, armado de la app, configuración y errores | [`infraestructura.md`](infraestructura.md) |
| `http/` | Piezas de schema y hook de autenticación compartidos | [`infraestructura.md`](infraestructura.md) |
| `auth/`, `modules/auth/` | Sesión del administrador | [`infraestructura.md`](infraestructura.md) |
| `db/` | Conexión, transacciones, migraciones | [`infraestructura.md`](infraestructura.md) |
| `domain/` | Reglas puras | [`dominio.md`](dominio.md) |
| `modules/products/` | Catálogo y stock | [`productos.md`](productos.md) |
| `modules/imports/`, `excel/` | Carga masiva por Excel | [`carga-masiva.md`](carga-masiva.md) |
| `modules/labels/`, `printing/` | Etiquetas de precio | [`etiquetas-codigo.md`](etiquetas-codigo.md) |
| `modules/common/` | Auditoría compartida | [`infraestructura.md`](infraestructura.md) |
| `backend/test/` | Pruebas | [`pruebas.md`](pruebas.md) |

## Variables de entorno
Se leen una sola vez al iniciar (`config.ts`); si falta algo obligatorio o es inválido, el servidor no arranca.

| Variable | Por defecto | Para qué |
|---|---|---|
| `DATABASE_URL` | — (obligatoria) | Conexión a PostgreSQL. |
| `JWT_SECRET` | — (obligatoria, ≥ 32 caracteres) | Firma de los tokens. |
| `ADMIN_USERNAME` | `admin` | Usuario administrador. |
| `ADMIN_PASSWORD_HASH` | vacío (nadie puede entrar) | Hash argon2id de la clave; se genera con `npx tsx src/auth/hash-cli.ts "<clave>"`. |
| `NODE_ENV` | `development` | `production` activa la cookie `Secure` (salvo `COOKIE_SECURE`). |
| `PORT` / `HOST` | `3000` / `0.0.0.0` | Dónde escucha (en el despliegue local, `127.0.0.1`). |
| `CORS_ORIGINS` | vacío | Orígenes permitidos, separados por coma (en desarrollo `http://localhost:5173`). |
| `FRONTEND_DIST` | vacío | Carpeta con la web compilada; si se define, la API también la sirve. |
| `COOKIE_SECURE` | según `NODE_ENV` | `false` permite la cookie de sesión sobre HTTP (red local sin HTTPS). |
| `ACCESS_TOKEN_TTL` / `REFRESH_TOKEN_TTL_SECONDS` | `15m` / 7 días | Duración de la sesión. |
| `RATE_LIMIT_MAX` / `LOGIN_RATE_LIMIT_MAX` | `600` / `5` por minuto | Límites de solicitudes. |
| `IMPORT_MAX_ROWS` / `IMPORT_MAX_FILE_BYTES` | `5000` / 2 MB | Límites de la carga masiva. |
| `PRINTER_DRIVER` | `windows` en Windows, si no `none` | `windows` (USB por spooler), `tcp` (red), `none`. |
| `PRINTER_NAME` | `SCH-370B` | Nombre exacto de la impresora en Windows. |
| `PRINTER_HOST` / `PRINTER_PORT` / `PRINTER_TIMEOUT_MS` | — / `9100` / `15000` | Para el driver `tcp` y el tiempo máximo de impresión. |

## Seguridad: cubierto y pendiente
Cubierto con pruebas: JWT (algoritmo fijo, vencimiento, tipo de token), límite de solicitudes (global y de login), helmet, CORS con lista de orígenes, límites de cuerpo y archivo, validación estricta (sin conversión de tipos ni campos extra), SQL siempre parametrizado, protección contra zip bombs / XXE / macros / fórmulas en Excel, errores y logs sin filtración de datos.

Pendiente o fuera de este código:
- **TLS y WAF** si algún día se expone fuera de la PC/red local (proxy inverso + WAF). Con proxy hay que configurar `trustProxy` para que el límite use la IP real.
- Los refresh tokens son *stateless*: no se pueden revocar antes de vencer (si hace falta, guardar su `jti`).
- `npm audit` reporta vulnerabilidades transitivas de `exceljs`; las rutas afectadas (extracción a disco, streaming) no se usan.
- **Copias de seguridad:** hoy las hace `despliegue/3_COPIA_DE_SEGURIDAD.bat` (`pg_dump`).
