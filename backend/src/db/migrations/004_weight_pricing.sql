-- Pesables fuera de Fiambres: el tipo (pesable / unitario) vuelve a elegirse al cargar el producto y se combina con la categoría.
--
-- Precios:
--  * unitario (de cualquier categoría): `price_unit` = precio por unidad.
--  * pesable de una categoría con precio por tramos (hoy solo Fiambres): `price_100g` y `price_250g`, como siempre.
--  * pesable de cualquier otra categoría: `price_unit` = precio por KILO.
-- Por eso `categories.is_weighable` (que decía "esta categoría es pesable") pasa a `tiered_pricing`:
-- "los pesables de esta categoría se cobran por tramos de 100 g / 250 g".
ALTER TABLE categories RENAME COLUMN is_weighable TO tiered_pricing;

ALTER TABLE products DROP CONSTRAINT products_prices_match_kind;
ALTER TABLE products ADD CONSTRAINT products_prices_match_kind CHECK (
  (price_unit IS NOT NULL AND price_100g IS NULL AND price_250g IS NULL AND price_unit >= 0)
  OR
  (kind = 'pesable' AND price_unit IS NULL AND price_100g IS NOT NULL AND price_250g IS NOT NULL
     AND price_100g >= 0 AND price_250g >= 0)
);
