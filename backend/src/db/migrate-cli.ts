import { loadConfig } from '../config.js'
import { createPgDb } from './pg.js'
import { migrate } from './migrate.js'

const db = await createPgDb(loadConfig().databaseUrl, { max: 1 })
console.log('Migraciones aplicadas:', await migrate(db))
await db.close()
