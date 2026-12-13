import { buildApp } from '../../src/app.js'
import { PrinterError, type Printer } from '../../src/printing/printer.js'
import { createTestDb } from './db.js'
import { testConfig } from './config.js'

export class FakePrinter implements Printer {
  jobs: Buffer[] = []
  fail = false
  async print(data: Buffer) {
    if (this.fail) throw new PrinterError('boom: detalle interno')
    this.jobs.push(data)
  }
}

export async function buildTestApp(overrides: Partial<ReturnType<typeof testConfig>> = {}) {
  const db = await createTestDb()
  const config = { ...testConfig(), ...overrides }
  const printer = new FakePrinter()
  const app = await buildApp({ db, config, printer })
  return { app, db, config, printer }
}
