# Plan: calculadora de ganancias (Don Antonio)

> **Estado: EN IMPLEMENTACIÓN (autorizada por el usuario).** Backend (etapas A y B) hecho, sin commitear y sin desplegar; faltan sus tests nuevos (sakura). La interfaz espera la aprobación de los bocetos.
> Actualizado el 2026-12-26. Reemplaza la versión anterior (costo por kilo, solo frontend, sin migración), que ya no vale. Este documento es autosuficiente.

Las rutas son relativas a `C:\Users\Tomi\OneDrive\Escritorio\M te ama\Don Antonio\`. Las líneas citadas son del 2026-12-26: antes de editar, confirmarlas con graphify.

## 0. Pedido original del usuario

> "Necesitamos implementar una calculadora de gastos que sirva para que, al cargar el costo de un posible producto, el cliente pueda indicar el porcentaje de ganancias a sacarle. Para los productos unitarios es simple: la ganancia se atribuye a esa unidad en base a su costo. Para los pesables que no sean fiambres también: la ganancia se carga sobre la venta del kilo (si se compran 10 kilos de pan, calcular para obtener 30% vendiendo el kilo). Lo complicado son productos como el fiambre, que se venden por peso y en cada corte se pierde una parte: la calculadora debería ofrecer tomar en cuenta la merma del corte. Debe ser otro panel accesible igual que productos o ventas; sirve para productos ya cargados o para uno suelto. Y al cargar un producto nuevo de forma manual, al poner costo y venta, el formulario muestra automáticamente el porcentaje de ganancia."

## 1. Decisiones vigentes

1. **El costo de todos los pesables es por pieza** (no por kilo). Con el peso de la pieza se deriva el costo por kilo. Vale también para los pesables que no son fiambre.
2. **Unitarios:** igual que hoy: recargo sobre el costo por unidad. No tienen datos de pieza.
3. `precio_costo` es el costo de la pieza en los pesables (no hay una columna aparte): los costos ya cargados sirven, solo les falta el peso.
4. En el producto se guardan el peso de la pieza, la merma y los porcentajes de ganancia.
5. **Pesables no fiambre:** un solo precio por kilo con su %; merma 0 por defecto.
6. **Fiambres:** 3 porcentajes independientes (kilo, menos de 250 g, 250 g o más). El "precio de 250 g" es el precio de **cada 100 g** llevando 250 g o más (un descuento); 1 kg usa esa tarifa. El precio por kilo es solo referencia: no se guarda como `price_unit`. Que 250 g salga menos que 249 g es esperado.
7. **Nunca se cambia solo un precio de venta ni un costo:** cambiar el costo no toca precios y cambiar un precio no toca el costo. La calculadora es un estimativo. El precio sugerido pasa al producto solo apretando **"Usar el calculado"** (también en las altas) y después se guarda como siempre. En vivo solo se actualiza lo informativo (precio sugerido y % de ganancia). Esto reemplaza el "actualizar automáticamente" de la especificación recibida.
8. El panel **Calculadora** va, además del cálculo en el formulario de producto.
9. **Precios con centavos**, sin selector de redondeo.
10. **Excel:** no suma columnas. Al importar un costo nuevo se conservan peso, merma y porcentajes.
11. **Recargo sobre el costo** (no margen sobre la venta). La merma **divide** y se aplica **una sola vez**.
12. "Calcular desde la compra" sale de la v1 para pesables: lo cubren el costo y el peso de la pieza.

## 2. Fórmulas

```
PesoNeto    = PesoPieza * (1 - merma)
CostoRealKg = CostoPieza / PesoNeto
PrecioKg    = CostoRealKg * (1 + gKg)
Precio100g  = CostoRealKg * 0,10 * (1 + g)      (g = g de menos de 250, o de 250 o más)
Unitario    = Costo * (1 + g)
Ganancia de un precio P ya cargado: P / CostoRealKg - 1   (en tramos, P = precio_100g * 10)
```

Validación: peso > 0, 0 <= merma < 100, porcentajes >= 0, precio máximo 9.999.999,99.

Implementación (`backend/src/domain/pricing.ts`, aritmética entera y un único redondeo al final; C = costo en centavos, W = gramos, M y G = % por 100):

```
por kilo   = C * 1000 * (10000 + G) / (W * (10000 - M))
cada 100 g = C * 100  * (10000 + G) / (W * (10000 - M))
```

Siempre se parte de costo y peso de pieza, nunca de un valor ya redondeado: por eso el kilo de referencia puede diferir en 1 centavo de `precio_100g * 10`.

### Ejemplos (casos de test)

| Caso | Datos | Resultado |
|---|---|---|
| Unitario | costo 900, 30% | 1170 |
| Pan | pieza 25.000, 10 kg, 30% | costo/kg 2500; 3250/kg |
| Fiambre sin merma | pieza 20.000, 4 kg, menor 250: 60%, desde 250: 30% | 800 y 650 cada 100 g |
| Fiambre con merma 10% | ídem, kilo 60% | costo/kg 5555,56; 888,89 y 722,22 cada 100 g; kilo de referencia 8888,89 |
| Inversa | costo/kg 5000, precios 800 y 760 | 60% y 52%; con merma 10%: 44% y 36,8% |

La merma divide, no se suma: sumar 10% a 5000 daría 5500 en lugar de 5555,56.

## 3. Modelo de datos y contrato (hecho)

### Columnas nuevas en `products` (migración `006_piece_pricing.sql`, todas nulas; no modifica datos)

| Columna | Campo API | Tipo y rango |
|---|---|---|
| `piece_weight_kg` | `peso_pieza_kg` | `numeric(9,3)`, > 0 |
| `waste_pct` | `merma_pct` | `numeric(5,2)`, 0 a 99,99 (NULL = 0) |
| `margin_kg_pct` | `margen_kg_pct` | `numeric(6,2)`, 0 a 9999,99 |
| `margin_lt250_pct` | `margen_menor_250_pct` | ídem |
| `margin_gte250_pct` | `margen_desde_250_pct` | ídem |

- Vienen en el objeto producto (`GET /products`, `/products/suggest`) y se aceptan en `POST /products` y `PATCH /products/:codigo`.
- Campo ausente o `""`: conserva el valor. `null`: lo borra.
- Aplican según el producto: unitario, ninguno; pesable por kilo, peso, merma y `margen_kg_pct`; pesable por tramos, los cinco. Un valor que no corresponde da `INVALID`; al cambiar de tipo o categoría los que dejan de corresponder se limpian.
- El margen de los unitarios no se guarda: se calcula de costo y precio.

### `POST /api/v1/products/price-preview` (con sesión; no lee ni escribe productos)

Cuerpo: `modalidad` (obligatorio: `unidad` | `kilo` | `tramos`), `precio_costo`, `peso_pieza_kg`, `merma_pct`, `margen_pct` (solo `unidad`), `margen_kg_pct`, `margen_menor_250_pct`, `margen_desde_250_pct`. Aceptan número o texto con coma o punto. Los que la modalidad no usa se ignoran.

Respuesta 200: `{modalidad, precio, precio_100g, precio_250g, precio_kg_referencia, costo_kg, faltan[], fuera_de_rango[]}`. Lo que no se puede calcular va en `null`. Un dato faltante no es error (se lista en `faltan`); un formato inválido es 400 `VALIDATION`.

`precio`, `precio_100g` y `precio_250g` son exactamente los campos que copia "Usar el calculado". `precio_kg_referencia` no se guarda.

El frontend no repite las fórmulas del sugerido: las pide a este endpoint (con espera antes de consultar, porque cuenta para el límite global de solicitudes).

## 4. Interfaz (pendiente de bocetos aprobados)

### Formulario de producto (alta, suma de stock y edición)
- Rótulo del costo: "Costo por unidad" en unitarios, "Costo de la pieza" en pesables.
- Pesables: peso de la pieza, merma y porcentajes según la modalidad.
- Precio sugerido con botón "Usar el calculado". Sin apretarlo, el precio no cambia.
- % de ganancia de los precios escritos, de solo lectura. En pesables necesita peso de pieza (usar `costo_kg`); sin él no se muestra número. Si el precio está por debajo del costo: "Pérdida: X%" como advertencia, sin bloquear el guardado.
- Sin costo, costo 0 o dato inválido: no muestra %, y nunca `NaN` ni `Infinity`. Costo vacío sobre un existente: usa el guardado y lo aclara.

### Panel `/calculadora`
- Producto cargado (buscador; trae costo, datos de pieza, precios y %) o producto suelto ("Por unidad / Por kilo / Fiambre"), sin pedir nombre ni categoría.
- Muestra precio(s) sugerido(s), costo por kilo real, kilo de referencia en fiambres y datos faltantes.
- El panel no escribe nada por su cuenta. A definir con los bocetos: cómo se ofrece "Usar el calculado" desde el panel (llevar al formulario del producto).

### Puntos de enganche en `frontend/src/`
- `features.ts`, `App.tsx`, `components/Layout.tsx` (arreglo `links`, línea 8), `api/products.ts` (tipos con los campos nuevos y la llamada al preview).
- `components/ProductFormModal.tsx`: `usesTiers` línea 104; `hasChanges` línea 110 (todo campo editable nuevo tiene que entrar en "¿Cerrar sin guardar?"); `textField` línea 279; campos de precio líneas 401 a 415; costo línea 417. Cambiar el rótulo del costo obliga a revisar los tests que lo buscan por texto.
- `components/Modal.tsx`: retiene y devuelve el foco; `bloqueado` impide cerrar mientras se guarda.
- Reutilizables: `parseMoneyText` y `formatMoney` (`utils/format.ts`), `hooks/useProductSuggestions.ts`, `hooks/useCategories.ts`, `components/SuggestionList.tsx`, `components/PageHead.tsx`, clases `.card .form .fila .campo .segmentos .aviso`.

### Cobro (no se toca)
`backend/src/domain/labelPrice.ts` (`calcLabelPrice`, línea 32) sigue igual: unitario por unidad; pesable por kilo `peso × precio / 1000`; con tramos, `precio_100g` si el peso es menor a 250 g y `precio_250g` desde 250 g (los dos por 100 g). Peso entre 100 g y 50 kg.

## 5. Etapas

| Etapa | Quién | Estado |
|---|---|---|
| A. Cálculo puro (`domain/pricing.ts`) | sasuke | Hecho |
| B. Migración, validación, guardado, DTO, Excel, preview, docs | sasuke | Hecho |
| B'. Tests de backend | sakura | Pendiente |
| C. Bocetos de formulario y panel (claro, oscuro, 375 px, cuarta entrada en el menú móvil) | ino | Pendiente de aprobación del usuario |
| D. Formulario y panel | sasuke | Pendiente (depende de C) |
| E. Tests de UI, e2e (sumar Fiambres con `tramos: true` a `frontend/e2e/helpers.ts`), auditoría y revisión | ino, sakura, itachi | Pendiente |

**Tests a cubrir (backend):** la tabla de ejemplos; límite de 249/250 g con `calcLabelPrice`; que la merma no se aplique dos veces; faltantes, costo 0, fuera de rango; edición parcial sin pérdida de datos; `null` borra; cambio de tipo o categoría limpia; la importación conserva; preview sin sesión (401) y sin escrituras; migración 006 sobre datos existentes.

**Criterios de hecho globales:** el panel y el formulario muestran los mismos valores para los mismos datos; ningún precio ni costo cambia sin una acción explícita; `npm test` y typecheck del backend, y `npm test`, `lint`, `build` y `test:e2e` del frontend, en verde.

## 6. Riesgos
- **Pesables existentes sin peso de pieza:** no hay sugerido ni % hasta cargarlo. Si algún costo se cargó por kilo y no por pieza, hay que corregirlo a mano.
- **Stock y libro:** `unit_cost` copia `precio_costo`, que en pesables es por pieza, igual que el stock. No hay conversión pendiente.
- **Despliegue:** hay migración (`006`); el backend la aplica solo al arrancar. Hacer una copia de la base antes.

## Flujo de trabajo del equipo
- kakashi coordina; ino diseña y prueba la UI; sasuke implementa; sakura testea y audita; itachi revisa optimización.
- graphify antes de grep o lectura de código; `graphify update .` después de modificar.
- Sin commits, push ni despliegue salvo pedido explícito.
