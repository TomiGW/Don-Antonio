# Infraestructura del backend

Archivos que arman la aplicación y que usan todos los módulos. Ruta base: `backend/src`.

## `server.ts` — punto de entrada
Secuencia de arranque: `loadConfig()` → `createPgDb()` → `migrate()` (aplica migraciones pendientes) → `buildApp()` → `listen`. En producción, si falta `ADMIN_PASSWORD_HASH` avisa en el log porque nadie podría entrar. Al recibir `SIGINT`/`SIGTERM` cierra la app (y con ella el pool de la base) antes de salir.

## `app.ts` — armado de la aplicación
`buildApp({ db, config, logStream?, printer? })` devuelve la instancia de Fastify **sin escuchar**: los tests la usan con `app.inject`, inyectando una base en memoria y una impresora falsa.

Orden de registro: manejo de errores → `helmet` (cabeceras de seguridad) → `cors` → `cookie` → `jwt` (HS256 fijo) → `rate-limit` → decorador `authenticate` → `GET /health` → rutas `/api/v1` (auth pública; productos, imports y etiquetas privadas) → frontend estático (si `FRONTEND_DIST`). Los logs ocultan `authorization`, cookies y contraseñas.
Validación de entrada estricta: Ajv con `removeAdditional:false`, `coerceTypes:false`, `allErrors:true` (un campo de más es un error; un número no se acepta como texto).

## `config.ts` — configuración
`loadConfig(env)` lee las variables (tabla en [`README.md`](README.md)), aplica valores por defecto y lanza un error claro si algo es inválido. Devuelve un objeto `Config` tipado que se pasa explícitamente a quien lo necesita (no hay variables globales).
- `int(nombre, defecto, env)`: entero positivo de una variable.
- Campos opcionales `cookieSecure` y `frontendDist` existen para el despliegue local.

## `errors.ts` — errores y respuestas
- **`AppError(statusCode, code, message, details?)`**: error *esperado*; su mensaje se muestra al usuario. Atajos: `badRequest`, `unauthorized`, `notFound`, `conflict`, `unprocessable`.
- **`missingField(campo)`** / **`invalidField(campo, aclaración?)`**: arman el 400 con los mensajes estándar y el detalle por campo. Usalos en vez de armar el objeto a mano.
- **`registerErrorHandler(app, { serveFrontend })`**: traduce todo error a `{error:{code,message,details?}}`: `AppError` tal cual; errores de schema de Ajv → 400 `VALIDATION` con un detalle por campo; cuerpos grandes → 413; otros 4xx → `BAD_REQUEST`; todo lo demás → 500 `INTERNAL` (el detalle solo va al log). También define el 404 y, con `serveFrontend`, devuelve `index.html` para los GET que no son de la API (para que funcione el router de la web).

## `http/schemas.ts` — piezas compartidas de las rutas
- `NO_CONTROL_CHARS`: patrón para textos sin caracteres de control.
- `codigoParam`: schema del parámetro `:codigo`.
- `requireAuth(app)`: agrega el hook que exige sesión en todas las rutas del plugin; corre en `onRequest`, es decir **antes** de validar el cuerpo (así un anónimo nunca ve errores de validación).

## `frontend.ts` — servir la web
`registerFrontend(app, dist)` registra `@fastify/static` con la carpeta compilada del frontend. Falla al arrancar si la carpeta no tiene `index.html`. Es lo que permite que en el despliegue local todo corra en un solo proceso y un solo origen (la cookie de sesión `SameSite=Strict` funciona sin CORS).

## Sesión del administrador
- **`auth/guard.ts`**: `makeAuthenticate(verify, adminUsername)` crea el hook que exige `Authorization: Bearer <jwt>`, verifica firma y vencimiento, que el token sea de tipo `access` y que el usuario sea el admin; deja el usuario en `req.admin`. Cualquier falla es el mismo 401 genérico.
- **`modules/auth/routes.ts`**: `login` (compara la clave con argon2 **siempre**, incluso con usuario inexistente, para no filtrar información por tiempos), `refresh`, `logout`, `me`. Emite dos tokens: access (15 min, JSON) y refresh (7 días, cookie `httpOnly` + `SameSite=Strict`, ruta `/api/v1/auth`, `Secure` según `cookieSecure`/`NODE_ENV`). Login tiene su propio límite (5/min).
- **`auth/hash-cli.ts`**: genera el hash argon2id. Acepta la clave como argumento o por la variable `ADMIN_PASSWORD_PLAIN` (la usa el instalador de Windows para evitar problemas de comillas).

## `db/` — base de datos
- **`db.ts`**: interfaces `Queryable` (`query`, `exec`) y `Db` (agrega `tx(fn)` y `close()`). Es la única dependencia de base que conocen los módulos; permite usar Postgres real o PGlite en las pruebas.
- **`pg.ts`**: `createPgDb(url, {schema?, max?})` implementa `Db` con un `pg.Pool` (tiempo máximo por consulta 30 s). `tx` hace `BEGIN/COMMIT` y `ROLLBACK` ante cualquier error. Los `NUMERIC`/`BIGINT` llegan como texto para no perder precisión.
- **`errors.ts`**: `isUniqueViolation(e)` detecta el código `23505` (restricción única).
- **`migrate.ts`**: `migrate(db)` aplica en orden alfabético los `.sql` de `db/migrations/` que no figuren en `schema_migrations`, cada uno en su transacción. **Para cambiar el esquema se agrega un archivo nuevo (`002_...sql`); nunca se edita uno ya aplicado.**
- **`migrate-cli.ts`**: `npm run migrate` aplica las pendientes sin levantar la API.
- **`migrations/001_init.sql`**: tablas, tipos (`product_kind`, `stock_source`, `batch_status`), secuencia de códigos e índices. Explicado en [`../modelo-de-datos.md`](../modelo-de-datos.md).
- **`migrations/002_categories.sql`**: tabla `categories` con las 6 categorías iniciales, y `products.description` y `products.category_id`. Los productos pesables existentes pasan a *Fiambres*; los unitarios quedan sin categoría hasta que se editen.
- **`migrations/004_weight_pricing.sql`**: `categories.is_weighable` pasa a `tiered_pricing` (los pesables de esa categoría se cobran por tramos) y la restricción `products_prices_match_kind` ahora admite un pesable con `price_unit` (precio por kilo). Los datos existentes no cambian.

## `modules/common/audit.ts`
`audit(q, actor, action, detail)` inserta una fila en `audit_log`. Se llama con el `q` de la transacción en curso para que el registro y el cambio se confirmen (o deshagan) juntos.
