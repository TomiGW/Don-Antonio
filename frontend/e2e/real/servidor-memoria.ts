/*
 * Backend real + Vite para e2e, con la base EN MEMORIA (PGlite). No lee backend/.env ni usa los puertos 3000/5173.
 * Desde la raíz del repo:
 *   node backend/node_modules/tsx/dist/cli.mjs frontend/e2e/real/servidor-memoria.ts
 * y en otra terminal (en frontend/):
 *   E2E_BASE_URL=http://localhost:5180 E2E_USER=admin E2E_PASSWORD='Clave-de-prueba-123!' npx playwright test --project=real
 * Al cortar el proceso se pierden todos los datos.
 */
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { buildTestApp } from '../../../backend/test/helpers/app'
import { ADMIN_PASSWORD, hashForTests } from '../../../backend/test/helpers/auth'

delete process.env.TEST_DATABASE_URL // siempre en memoria, nunca una base externa

const { app } = await buildTestApp({ adminPasswordHash: await hashForTests(ADMIN_PASSWORD), loginRateLimitMax: 1000 })
await app.listen({ port: 3100, host: '127.0.0.1' })

const vite = await createServer({
  root: fileURLToPath(new URL('../..', import.meta.url)),
  cacheDir: join(tmpdir(), 'don-antonio-e2e-vite'), // no pisar la caché del Vite de desarrollo
  server: { port: 5180, strictPort: true, proxy: { '/api': 'http://127.0.0.1:3100' } },
})
await vite.listen()
console.log('Listo: API en memoria en :3100, web en http://localhost:5180')
