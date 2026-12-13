import type { Config } from '../../src/config.js'

export function testConfig(): Config {
  return {
    nodeEnv: 'test',
    port: 0,
    databaseUrl: '',
    jwtSecret: 'x'.repeat(48),
    corsOrigins: ['http://localhost:5173'],
    adminUsername: 'admin',
    adminPasswordHash: '', // los tests de auth lo generan
    importMaxRows: 5000,
    importMaxFileBytes: 2 * 1024 * 1024,
    accessTokenTtl: '15m',
    refreshTokenTtlSeconds: 7 * 24 * 3600,
    loginRateLimitMax: 5,
    globalRateLimitMax: 100_000,
    printerDriver: 'none',
    printerName: 'SCH-370B',
    printerHost: '',
    printerPort: 9100,
    printerTimeoutMs: 1000,
  }
}
