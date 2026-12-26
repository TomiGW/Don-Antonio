-- El costo pasa a ser opcional: NULL = producto sin costo cargado.
-- Los CHECK (>= 0) se mantienen: con NULL el resultado es desconocido y el CHECK lo acepta.
-- El libro de stock copia el costo del producto en cada movimiento, por eso también admite NULL.
ALTER TABLE products ALTER COLUMN cost_price DROP NOT NULL;
ALTER TABLE stock_entries ALTER COLUMN unit_cost DROP NOT NULL;
