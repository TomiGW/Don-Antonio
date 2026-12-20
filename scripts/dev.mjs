// Levanta Don Antonio en modo desarrollo: BD (Docker) + API (3000) + Web (5173).
// Uso: npm run dev   (desde la raíz). Sin dependencias, solo Node.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BACKEND = path.join(ROOT, 'backend')
const FRONTEND = path.join(ROOT, 'frontend')
const COMPOSE = 'backend/docker-compose.yml' // relativo a ROOT (evita problemas con espacios en la ruta)
const IS_WIN = process.platform === 'win32'

const C = { reset: '\x1b[0m', cyan: '\x1b[36m', magenta: '\x1b[35m', red: '\x1b[31m', green: '\x1b[32m', dim: '\x1b[2m' }
const info = (m) => console.log(`${C.green}[dev]${C.reset} ${m}`)
const fail = (m) => {
  console.error(`${C.red}[dev] ERROR:${C.reset} ${m}`)
  process.exit(1)
}

/** Ejecuta un comando en primer plano heredando la salida. Devuelve el código de salida. */
function run(cmd, args, cwd = ROOT) {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: IS_WIN })
  return r.status ?? 1
}

function checkDocker() {
  const r = spawnSync('docker', ['info'], { stdio: 'ignore', shell: IS_WIN, timeout: 30000 })
  if (r.status !== 0) {
    fail('Docker no responde. Abrí Docker Desktop, esperá a que termine de iniciar y volvé a correr "npm run dev".')
  }
}

function checkEnv() {
  const envPath = path.join(BACKEND, '.env')
  const hint = 'Copiá backend/.env.example a backend/.env y completá los valores (ver README, sección Desarrollo).'
  if (!existsSync(envPath)) fail(`Falta backend/.env. ${hint}`)
  const hasDb = readFileSync(envPath, 'utf8')
    .split(/\r?\n/)
    .some((l) => /^\s*DATABASE_URL\s*=\s*\S+/.test(l))
  if (!hasDb) fail(`backend/.env no tiene DATABASE_URL. ${hint}`)
}

function installIfNeeded(dir, name) {
  if (existsSync(path.join(dir, 'node_modules'))) return
  info(`Instalando dependencias de ${name} (no había node_modules)...`)
  if (run('npm', ['install'], dir) !== 0) fail(`Falló "npm install" en ${name}.`)
}

/** true si algo ya escucha en el puerto (IPv4 o IPv6 loopback). */
function portBusy(port) {
  const probe = (host) =>
    new Promise((resolve) => {
      const s = net.connect({ port, host })
      s.setTimeout(1500)
      s.once('connect', () => (s.destroy(), resolve(true)))
      s.once('timeout', () => (s.destroy(), resolve(false)))
      s.once('error', () => resolve(false))
    })
  return Promise.all([probe('127.0.0.1'), probe('::1')]).then((r) => r.some(Boolean))
}

const children = []
let shuttingDown = false

function killTree(child) {
  if (!child.pid || child.exitCode !== null) return
  if (IS_WIN) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {
      try {
        child.kill('SIGTERM')
      } catch {}
    }
  }
}

function shutdown(code) {
  if (shuttingDown) return
  shuttingDown = true
  info('Apagando API y web... (la base de datos sigue corriendo; "npm run db:down" la apaga)')
  children.forEach(killTree)
  setTimeout(() => process.exit(code), 300)
}

function launch(name, color, dir) {
  const child = spawn('npm', ['run', 'dev'], {
    cwd: dir,
    shell: IS_WIN,
    detached: !IS_WIN,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, FORCE_COLOR: '1' },
  })
  children.push(child)
  const prefix = `${color}[${name}]${C.reset} `
  const pipe = (stream, out) => {
    let buf = ''
    stream.on('data', (d) => {
      buf += d.toString()
      const lines = buf.split(/\r?\n/)
      buf = lines.pop()
      for (const l of lines) out.write(prefix + l + '\n')
    })
    stream.on('end', () => buf && out.write(prefix + buf + '\n'))
  }
  pipe(child.stdout, process.stdout)
  pipe(child.stderr, process.stderr)
  child.on('exit', (code, signal) => {
    if (shuttingDown) return
    console.error(
      `${C.red}[dev] "${name}" se detuvo (${signal ? 'señal ' + signal : 'código ' + code}). Se apaga el resto.${C.reset}`,
    )
    shutdown(code || 1)
  })
  child.on('error', (e) => {
    console.error(`${C.red}[dev] No se pudo iniciar "${name}": ${e.message}${C.reset}`)
    shutdown(1)
  })
}

async function main() {
  checkDocker()
  checkEnv()

  info('Levantando la base de datos (Docker)...')
  if (run('docker', ['compose', '-f', COMPOSE, 'up', '-d', '--wait', 'db']) !== 0) {
    fail('No se pudo levantar la base de datos con Docker. Revisá el mensaje de arriba.')
  }

  installIfNeeded(BACKEND, 'backend')
  installIfNeeded(FRONTEND, 'frontend')

  info('Aplicando migraciones...')
  if (run('npm', ['run', 'migrate'], BACKEND) !== 0) fail('Fallaron las migraciones. Revisá el mensaje de arriba.')

  for (const [port, what] of [[3000, 'la API'], [5173, 'la web']]) {
    if (await portBusy(port)) {
      fail(`El puerto ${port} (${what}) ya está en uso. Cerrá el programa que lo usa (¿otro "npm run dev" abierto?) y reintentá.`)
    }
  }

  process.on('SIGINT', () => shutdown(0))
  process.on('SIGTERM', () => shutdown(0))
  if (IS_WIN) process.on('SIGBREAK', () => shutdown(0))

  launch('api', C.cyan, BACKEND)
  launch('web', C.magenta, FRONTEND)
  info(`Listo. Abrí ${C.green}http://localhost:5173${C.reset} en el navegador. Ctrl+C para apagar.`)
}

main().catch((e) => fail(e?.message ?? String(e)))
