/** Punto de entrada: carga la configuración, conecta a PostgreSQL, aplica las migraciones y levanta la API. */
import { buildApp } from './app.js'
import { loadConfig } from './config.js'
import { createPgDb } from './db/pg.js'
import { migrate } from './db/migrate.js'

const config = loadConfig()
const db = await createPgDb(config.databaseUrl)
await migrate(db)
const app = await buildApp({ db, config })

if (config.nodeEnv === 'production' && !config.adminPasswordHash) {
  app.log.warn('ADMIN_PASSWORD_HASH no está configurado: nadie podrá iniciar sesión')
}

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => { void app.close().then(() => process.exit(0)) })
}

await app.listen({ port: config.port, host: process.env.HOST ?? '0.0.0.0' })
