CREATE TYPE product_kind AS ENUM ('pesable', 'unitario');
CREATE TYPE stock_source AS ENUM ('manual', 'import', 'adjustment');
CREATE TYPE batch_status AS ENUM ('pending', 'committed', 'cancelled', 'expired');

CREATE SEQUENCE product_code_seq;

CREATE TABLE products (
  id            bigserial PRIMARY KEY,
  code          text NOT NULL UNIQUE,
  name          text NOT NULL,
  brand         text NOT NULL,
  name_key      text NOT NULL,   -- normalizado (sin tildes/mayúsculas) para unicidad y búsqueda
  brand_key     text NOT NULL,
  kind          product_kind NOT NULL,
  price_unit    numeric(12,2),
  price_100g    numeric(12,2),
  price_250g    numeric(12,2),
  cost_price    numeric(12,2) NOT NULL CHECK (cost_price >= 0),
  stock         integer NOT NULL DEFAULT 0,
  is_offer      boolean NOT NULL DEFAULT false,
  last_entry_at timestamptz,
  deleted_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT products_prices_match_kind CHECK (
    (kind = 'unitario' AND price_unit IS NOT NULL AND price_100g IS NULL AND price_250g IS NULL AND price_unit >= 0)
    OR
    (kind = 'pesable' AND price_unit IS NULL AND price_100g IS NOT NULL AND price_250g IS NOT NULL
       AND price_100g >= 0 AND price_250g >= 0)
  )
);

-- Productos únicos por nombre+marca salvo que sean oferta (y solo entre los no eliminados).
CREATE UNIQUE INDEX products_unique_name_brand
  ON products (name_key, brand_key) WHERE NOT is_offer AND deleted_at IS NULL;
CREATE INDEX products_name_key_idx ON products (name_key text_pattern_ops);

CREATE TABLE distributors (
  id       bigserial PRIMARY KEY,
  name     text NOT NULL,
  name_key text NOT NULL UNIQUE
);

-- Libro de movimientos: inmutable. products.stock = SUM(delta).
CREATE TABLE stock_entries (
  id              bigserial PRIMARY KEY,
  product_id      bigint NOT NULL REFERENCES products(id),
  distributor_id  bigint REFERENCES distributors(id),
  delta           integer NOT NULL,
  unit_cost       numeric(12,2) NOT NULL CHECK (unit_cost >= 0),
  entered_at      timestamptz NOT NULL DEFAULT now(),
  source          stock_source NOT NULL,
  import_batch_id uuid,
  CONSTRAINT stock_entries_delta_sign CHECK (source = 'adjustment' OR delta >= 0)
);
CREATE INDEX stock_entries_product_idx ON stock_entries (product_id, entered_at DESC);

CREATE TABLE import_batches (
  id          uuid PRIMARY KEY,
  status      batch_status NOT NULL DEFAULT 'pending',
  file_sha256 text NOT NULL,
  payload     jsonb NOT NULL,   -- filas ya validadas: el commit NO vuelve a leer el archivo
  report      jsonb NOT NULL,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id     bigserial PRIMARY KEY,
  at     timestamptz NOT NULL DEFAULT now(),
  actor  text NOT NULL,
  action text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'
);
