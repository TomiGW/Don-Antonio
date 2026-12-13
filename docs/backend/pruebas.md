# Pruebas del backend (`backend/test`)

Se ejecutan con **Vitest**. `npm test` corre todo salvo rendimiento.

| Carpeta | Qué prueba |
|---|---|
| `unit/` | Funciones puras sin base de datos: `normalize`, `validation`, `classify`, `labelPrice`, `tspl` (etiqueta y SVG) y `excel-parser` (lectura de planillas). |
| `integration/` | La API completa con `app.inject` y base de datos: `auth`, `health`, `products`, `imports`, `labels`, `frontend` (servido por la API). |
| `security/` | Ataques y límites: tokens manipulados, rate limit, cabeceras, CORS, inyección SQL, cuerpos enormes, zip bombs, macros, XXE, fórmulas, filtración de errores. |
| `perf/` | Presupuestos de rendimiento (5.000 filas, autocompletado). Se corre aparte: `npm run test:perf` y escribe `perf-report.md`. |
| `helpers/` | Utilidades: `app.ts` (`buildTestApp` con impresora falsa), `db.ts` + `pglite.ts` (base de datos de prueba), `config.ts`, `auth.ts` (`buildAuthedApp`: app con admin de prueba ya logueado), `upload.ts` (subir un archivo al dry-run), `xlsx.ts` (armar Excels en memoria) y `reset.ts` (`resetDb`: vacía las tablas entre pruebas). |

## Base de datos de las pruebas
- **Sin configuración:** usa **PGlite** (PostgreSQL compilado a WASM, en memoria): no hace falta Docker y cada archivo de prueba tiene su base aislada.
- **Con Postgres real:** definir `TEST_DATABASE_URL` (p. ej. `postgres://donantonio:donantonio@localhost:55432/donantonio`); cada archivo usa un *schema* propio.

## Escribir una prueba nueva
1. `buildAuthedApp()` (de `helpers/auth.ts`) arma la app con base y impresora falsas y un token de admin listo; para pruebas sin sesión usar `buildTestApp()`. La impresora falsa guarda lo "impreso" en `printer.jobs` y `printer.fail = true` simula una falla.
2. Llamar `app.inject({ method, url, headers, payload })`.
3. Cerrar con `await app.close()` en `afterAll`.
Las reglas de negocio nuevas deberían ir primero como prueba unitaria en `unit/` si pueden expresarse como función pura.
