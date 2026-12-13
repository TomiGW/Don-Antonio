import { buildApp } from '../../src/app.js'
import { createTestDb } from './db.js'
import { testConfig } from './config.js'

export async function buildTestApp(overrides: Partial<ReturnType<typeof testConfig>> = {}) {
  const db = await createTestDb()
  const config = { ...testConfig(), ...overrides }
  const app = await buildApp({ db, config })
  return { app, db, config }
}
