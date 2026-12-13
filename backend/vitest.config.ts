import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // Cada archivo levanta su propia DB aislada (PGlite en memoria o schema propio en Postgres real).
    pool: 'forks',
  },
})
