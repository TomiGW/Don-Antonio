import type { Queryable } from '../../db/db.js'

export async function audit(q: Queryable, actor: string, action: string, detail: Record<string, unknown> = {}) {
  await q.query('INSERT INTO audit_log(actor, action, detail) VALUES ($1, $2, $3::jsonb)', [actor, action, JSON.stringify(detail)])
}

export function isUniqueViolation(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === '23505'
}
