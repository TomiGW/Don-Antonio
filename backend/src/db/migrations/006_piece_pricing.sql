-- Datos de pieza para la calculadora de precios de pesables. El costo (`cost_price`) de un pesable es el de la PIEZA
-- completa: con su peso y la merma se deriva el costo por kilo. Todas las columnas son opcionales (NULL = sin dato)
-- y no se modifican los datos existentes.
ALTER TABLE products ADD COLUMN piece_weight_kg numeric(9,3) CHECK (piece_weight_kg > 0);
ALTER TABLE products ADD COLUMN waste_pct numeric(5,2) CHECK (waste_pct >= 0 AND waste_pct < 100);
ALTER TABLE products ADD COLUMN margin_kg_pct numeric(6,2) CHECK (margin_kg_pct >= 0);
ALTER TABLE products ADD COLUMN margin_lt250_pct numeric(6,2) CHECK (margin_lt250_pct >= 0);
ALTER TABLE products ADD COLUMN margin_gte250_pct numeric(6,2) CHECK (margin_gte250_pct >= 0);
