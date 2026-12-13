/** Utilidad de línea de comandos: genera el hash argon2id de la clave del admin (para `ADMIN_PASSWORD_HASH`). */
import argon2 from 'argon2'

const pw = process.argv[2] ?? process.env.ADMIN_PASSWORD_PLAIN
if (!pw || pw.length < 12) { console.error('Uso: npx tsx src/auth/hash-cli.ts "<clave de al menos 12 caracteres>"'); process.exit(1) }
console.log(await argon2.hash(pw, { type: argon2.argon2id }))
