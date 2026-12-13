import type { Db } from '../../src/db/db.js'

export async function resetDb(db: Db) {
  await db.exec(`TRUNCATE products, stock_entries, distributors, import_batches, audit_log, sales, sale_items RESTART IDENTITY CASCADE;
                 ALTER SEQUENCE product_code_seq RESTART WITH 1;
                 ALTER SEQUENCE sale_code_seq RESTART WITH 1;
                 DELETE FROM categories WHERE id > 6;`)
}
