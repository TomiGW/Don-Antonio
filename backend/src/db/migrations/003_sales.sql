-- Ventas manuales (sin facturación) y movimientos de stock asociados.
-- Las ventas no se editan; borrar una venta es lógico (`deleted_at`) y devuelve el stock de los unitarios.
CREATE TYPE payment_method AS ENUM ('efectivo', 'transferencia', 'debito');

CREATE SEQUENCE sale_code_seq;

CREATE TABLE sales (
  id             bigserial PRIMARY KEY,
  code           text NOT NULL UNIQUE,            -- V-000123
  sold_at        timestamptz NOT NULL DEFAULT now(),
  total          numeric(12,2) NOT NULL CHECK (total >= 0),
  payment_method payment_method NOT NULL,
  amount_paid    numeric(12,2),                   -- solo efectivo: lo que entregó el cliente
  change_given   numeric(12,2),                   -- solo efectivo: vuelto
  deleted_at     timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_cash_fields CHECK (
    (payment_method = 'efectivo' AND amount_paid IS NOT NULL AND change_given IS NOT NULL
       AND amount_paid >= total AND change_given = amount_paid - total)
    OR
    (payment_method <> 'efectivo' AND amount_paid IS NULL AND change_given IS NULL)
  )
);
CREATE INDEX sales_sold_at_idx ON sales (sold_at DESC);

-- Línea de venta. `quantity`: unidades (unitario) o gramos (pesable).
-- `unit_price`: precio por unidad (unitario) o precio calculado de la línea (pesable). Se guarda el precio del momento.
CREATE TABLE sale_items (
  id           bigserial PRIMARY KEY,
  sale_id      bigint NOT NULL REFERENCES sales(id),
  product_id   bigint NOT NULL REFERENCES products(id),
  product_code text NOT NULL,
  product_name text NOT NULL,
  kind         product_kind NOT NULL,
  quantity     integer NOT NULL CHECK (quantity > 0),
  unit_price   numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  line_total   numeric(12,2) NOT NULL CHECK (line_total >= 0)
);
CREATE INDEX sale_items_sale_idx ON sale_items (sale_id);
CREATE INDEX sale_items_product_idx ON sale_items (product_id);

-- Nuevos orígenes de movimientos de stock: venta, devolución por borrado de venta y fiambre vendido entero.
ALTER TYPE stock_source ADD VALUE 'sale';
ALTER TYPE stock_source ADD VALUE 'sale_reversal';
ALTER TYPE stock_source ADD VALUE 'whole_unit';

-- Solo los ingresos (manual/import) deben ser positivos; el resto de los orígenes puede restar.
-- (No nombra los valores nuevos: Postgres no deja usarlos en la misma transacción que los crea.)
ALTER TABLE stock_entries DROP CONSTRAINT stock_entries_delta_sign;
ALTER TABLE stock_entries ADD CONSTRAINT stock_entries_delta_sign
  CHECK (NOT (source IN ('manual', 'import')) OR delta >= 0);
