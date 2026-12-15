import { writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import type { Db } from '../../src/db/db.js'
import { buildAuthedApp } from '../helpers/auth.js'
import { buildXlsx, manyRows, sheet } from '../helpers/xlsx.js'
import { uploadDryRun } from '../helpers/upload.js'

// Presupuestos ajustables por entorno. Se miden contra TEST_DATABASE_URL (Postgres real) cuando está definida.
const BUDGET = {
  dryRunMs: Number(process.env.PERF_DRYRUN_MS ?? 5000),
  commitMs: Number(process.env.PERF_COMMIT_MS ?? 3000),
  suggestP95Ms: Number(process.env.PERF_SUGGEST_P95_MS ?? 100),
  loopLagMs: Number(process.env.PERF_LOOP_LAG_MS ?? 250),
}
const ROWS = Number(process.env.PERF_ROWS ?? 5000)
const report: Record<string, string> = {}
const mb = (b: number) => (b / 1024 / 1024).toFixed(0)

describe(`performance (${ROWS} filas, DB: ${process.env.TEST_DATABASE_URL ? 'Postgres real' : 'PGlite'})`, () => {
  let app: FastifyInstance, db: Db, auth: Record<string, string>
  beforeAll(async () => { ({ app, db, auth } = await buildAuthedApp({ loginRateLimitMax: 100_000, importMaxRows: ROWS, importMaxFileBytes: 5 * 1024 * 1024 })) })
  afterAll(async () => {
    await app.close()
    const db_ = process.env.TEST_DATABASE_URL ? 'Postgres real' : 'PGlite'
    const md = `# Resultado de performance (${ROWS} filas, ${db_})\n\n| Medición | Resultado |\n|---|---|\n` + Object.entries(report).map(([k, v]) => `| ${k} | ${v} |`).join('\n') + '\n'
    writeFileSync(new URL('../../perf-report.md', import.meta.url), md)
    console.log(md)
  })

  let batchId: string

  it('dry-run no bloquea el event loop y entra en presupuesto', async () => {
    const file = await buildXlsx([...sheet(), ...manyRows(ROWS)])
    report['archivo xlsx'] = `${(file.length / 1024).toFixed(0)} KB`
    let maxLag = 0, last = performance.now()
    const timer = setInterval(() => { const now = performance.now(); maxLag = Math.max(maxLag, now - last - 10); last = now }, 10)
    const rssBefore = process.memoryUsage().rss
    const t0 = performance.now()
    const res = await uploadDryRun(app, auth, 'grande.xlsx', file)
    const ms = performance.now() - t0
    clearInterval(timer)
    expect(res.statusCode).toBe(200)
    expect(res.json().canContinue).toBe(true)
    batchId = res.json().batchId
    report['dry-run'] = `${ms.toFixed(0)} ms (presupuesto ${BUDGET.dryRunMs})`
    report['lag máx. event loop'] = `${maxLag.toFixed(0)} ms (presupuesto ${BUDGET.loopLagMs})`
    report['RSS delta (main)'] = `${mb(process.memoryUsage().rss - rssBefore)} MB`
    expect(ms).toBeLessThan(BUDGET.dryRunMs)
    expect(maxLag).toBeLessThan(BUDGET.loopLagMs)
  })

  it('commit masivo entra en presupuesto', async () => {
    const t0 = performance.now()
    const res = await app.inject({ method: 'POST', url: `/api/v1/imports/products/${batchId}/commit`, headers: auth })
    const ms = performance.now() - t0
    expect(res.statusCode).toBe(200)
    expect(res.json().created).toBe(ROWS)
    report['commit'] = `${ms.toFixed(0)} ms (presupuesto ${BUDGET.commitMs})`
    expect(ms).toBeLessThan(BUDGET.commitMs)
  })

  it('un segundo dry-run sobre todo-existente (warnings masivos) sigue en presupuesto', async () => {
    const file = await buildXlsx([...sheet(), ...manyRows(ROWS)])
    const t0 = performance.now()
    const res = await uploadDryRun(app, auth, 'otra.xlsx', file)
    const ms = performance.now() - t0
    expect(res.json().summary.existingProducts).toBe(ROWS)
    expect(res.json().warnings).toHaveLength(200) // truncado
    report['dry-run (todo existente)'] = `${ms.toFixed(0)} ms`
    expect(ms).toBeLessThan(BUDGET.dryRunMs)
  })

  it('autocompletado con el catálogo cargado: p95 en presupuesto', async () => {
    const times: number[] = []
    for (let i = 0; i < 100; i++) {
      const q = ['item b1', 'item b25', 'p-0001', 'fiambre', 'item'][i % 5]!
      const t0 = performance.now()
      const r = await app.inject({ method: 'GET', url: `/api/v1/products/suggest?q=${encodeURIComponent(q)}`, headers: auth })
      times.push(performance.now() - t0)
      expect(r.statusCode).toBe(200)
    }
    times.sort((a, b) => a - b)
    const p95 = times[Math.floor(times.length * 0.95)]!
    report['suggest p95'] = `${p95.toFixed(1)} ms (presupuesto ${BUDGET.suggestP95Ms})`
    expect(p95).toBeLessThan(BUDGET.suggestP95Ms)
  })

  it('cargas manuales en serie: throughput', async () => {
    const n = 100
    const t0 = performance.now()
    for (let i = 0; i < n; i++) {
      const r = await app.inject({ method: 'POST', url: '/api/v1/products', headers: auth, payload: {
        nombre: `Manual ${i}`, marca: 'M', categoria: 'Lacteos', tipo: 'unitario', precio: 10, precio_costo: 5, cantidad: 1 } })
      expect(r.statusCode).toBe(200)
    }
    report['POST /products'] = `${((performance.now() - t0) / n).toFixed(1)} ms/carga`
    expect((await db.query('SELECT count(*)::int c FROM products')).rows[0].c).toBe(ROWS + n)
  })
})
