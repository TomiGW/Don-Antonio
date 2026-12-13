-- Categorías de productos + descripción.
-- `is_weighable` define cómo se vende: las categorías pesables (hoy solo Fiambres) usan precio por 100 g / 250 g
-- y el producto queda con `kind = 'pesable'`; todas las demás se venden por unidad (`kind = 'unitario'`).
-- Las categorías nuevas se crean desde la API/planilla y siempre son por unidad.
CREATE TABLE categories (
  id          bigserial PRIMARY KEY,
  name        text NOT NULL,
  name_key    text NOT NULL UNIQUE,   -- normalizado (sin tildes/mayúsculas), igual que products.name_key
  is_weighable boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO categories (name, name_key, is_weighable) VALUES
  ('Fiambres', 'fiambres', true),
  ('Lacteos',  'lacteos',  false),
  ('Pastas',   'pastas',   false),
  ('Conservar','conservar',false),
  ('Bebidas',  'bebidas',  false),
  ('Veganos',  'veganos',  false);

ALTER TABLE products
  ADD COLUMN description text,
  ADD COLUMN category_id bigint REFERENCES categories(id);

-- Productos ya cargados: los pesables pasan a Fiambres (el tipo ahora lo define la categoría).
-- Los unitarios no tienen una categoría que se pueda inferir: quedan "sin categoría" (NULL) hasta que se editen.
UPDATE products SET category_id = (SELECT id FROM categories WHERE name_key = 'fiambres') WHERE kind = 'pesable';

CREATE INDEX products_category_idx ON products (category_id);
