import { defineConfig, devices } from '@playwright/test'

/*
 * Dos proyectos:
 *  - `mock` (npm run test:e2e): carpeta e2e/, API mockeada con `page.route`. No necesita backend, credenciales ni datos
 *    reales; solo el servidor de Vite (se levanta solo).
 *  - `real` (npm run test:e2e:real): carpeta e2e/real/, contra el BACKEND REAL de desarrollo. Requiere el backend en
 *    http://localhost:3000 (Vite lo proxea) y las variables de entorno E2E_USER / E2E_PASSWORD (no se guardan en el repo).
 *    Los datos que crea llevan el prefijo `E2E-<timestamp>` y se borran al terminar. Va en serie (1 worker) porque
 *    comparte datos y el login tiene límite de intentos.
 */
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
    viewport: { width: 1280, height: 720 },
  },
  projects: [
    { name: 'mock', fullyParallel: true, testIgnore: '**/real/**', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } },
    { name: 'real', fullyParallel: false, workers: 1, testMatch: '**/real/**/*.spec.ts', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } },
  ],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
  },
})
