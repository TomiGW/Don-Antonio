/** Configuración del backend, leída de variables de entorno (ver `.env.example`). Falla al iniciar si algo es inválido. */
export interface Config {
  nodeEnv: 'development' | 'test' | 'production'
  port: number
  databaseUrl: string
  jwtSecret: string
  corsOrigins: string[]
  adminUsername: string
  adminPasswordHash: string
  importMaxRows: number
  importMaxFileBytes: number
  accessTokenTtl: string
  refreshTokenTtlSeconds: number
  loginRateLimitMax: number
  globalRateLimitMax: number
  printerDriver: 'windows' | 'tcp' | 'none'
  printerName: string
  printerHost: string
  printerPort: number
  printerTimeoutMs: number
  /** Forzar o no el flag Secure de la cookie de sesión. Por defecto: solo en production. */
  cookieSecure?: boolean
  /** Carpeta con el build del frontend (si se define, la API también sirve la web). */
  frontendDist?: string
}

/** Entero positivo de una variable de entorno (o su valor por defecto). */
function int(name: string, def: number, env: NodeJS.ProcessEnv): number {
  const raw = env[name]
  if (raw === undefined || raw === '') return def
  const n = Number(raw)
  if (!Number.isInteger(n) || n <= 0) throw new Error(`Variable de entorno ${name} inválida`)
  return n
}

/** Lee y valida las variables de entorno; devuelve la configuración con sus valores por defecto. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const nodeEnv = (env.NODE_ENV ?? 'development') as Config['nodeEnv']
  const jwtSecret = env.JWT_SECRET ?? ''
  if (jwtSecret.length < 32) throw new Error('JWT_SECRET debe tener al menos 32 caracteres')
  if (!env.DATABASE_URL) throw new Error('Falta DATABASE_URL')
  const driver = env.PRINTER_DRIVER ?? (nodeEnv === 'test' ? 'none' : process.platform === 'win32' ? 'windows' : 'none')
  if (driver !== 'windows' && driver !== 'tcp' && driver !== 'none') throw new Error('PRINTER_DRIVER inválido (windows|tcp|none)')
  return {
    nodeEnv,
    port: int('PORT', 3000, env),
    databaseUrl: env.DATABASE_URL,
    jwtSecret,
    corsOrigins: (env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    adminUsername: env.ADMIN_USERNAME ?? 'admin',
    adminPasswordHash: env.ADMIN_PASSWORD_HASH ?? '',
    importMaxRows: int('IMPORT_MAX_ROWS', 5000, env),
    importMaxFileBytes: int('IMPORT_MAX_FILE_BYTES', 2 * 1024 * 1024, env),
    accessTokenTtl: env.ACCESS_TOKEN_TTL ?? '15m',
    refreshTokenTtlSeconds: int('REFRESH_TOKEN_TTL_SECONDS', 7 * 24 * 3600, env),
    loginRateLimitMax: int('LOGIN_RATE_LIMIT_MAX', 5, env),
    globalRateLimitMax: int('RATE_LIMIT_MAX', 600, env),
    printerDriver: driver,
    printerName: env.PRINTER_NAME || 'SCH-370B',
    printerHost: env.PRINTER_HOST ?? '',
    printerPort: int('PRINTER_PORT', 9100, env),
    printerTimeoutMs: int('PRINTER_TIMEOUT_MS', 15000, env),
    cookieSecure: env.COOKIE_SECURE === undefined || env.COOKIE_SECURE === '' ? undefined : env.COOKIE_SECURE === 'true',
    frontendDist: env.FRONTEND_DIST || undefined,
  }
}
