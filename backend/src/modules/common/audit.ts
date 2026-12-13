import type { Queryable } from '../../db/db.js'

/**
 * Registra una acción del administrador en `audit_log`.
 * Se llama dentro de la misma transacción que el cambio, así el registro nunca queda desfasado.
 * @param action identificador estable, p. ej. `product.create`, `import.commit`, `label.print`.
 */
export async function audit(q: Queryable, actor: string, action: string, detail: Record<string, unknown> = {}) {
  await q.query('INSERT INTO audit_log(actor, action, detail) VALUES ($1, $2, $3::jsonb)', [actor, action, JSON.stringify(detail)])
}
