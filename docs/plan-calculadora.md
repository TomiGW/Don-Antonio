# Plan: calculadora de ganancias (Don Antonio)

> **Estado: PLANIFICADO, sin implementar. No empezar hasta que el usuario lo asigne.**
> Fecha: 2026-12-22. Plan base elaborado por shikamaru (solo lectura: no se modificaron archivos ni se corrieron tests). Este documento es autosuficiente: no hace falta haber visto la conversación.

Las rutas son relativas a `C:\Users\Tomi\OneDrive\Escritorio\M te ama\Don Antonio\`. **Las líneas citadas son del árbol de trabajo sin commitear al momento de planificar**: antes de editar, confirmarlas con graphify, porque pueden haberse corrido.

## 0. Pedido original del usuario

> "Necesitamos implementar una calculadora de gastos que sirva para que, al cargar el costo de un posible producto, el cliente pueda indicar el porcentaje de ganancias a sacarle. Para los productos unitarios es simple: la ganancia se atribuye a esa unidad en base a su costo. Para los pesables que no sean fiambres también: la ganancia se carga sobre la venta del kilo (si se compran 10 kilos de pan, calcular para obtener 30% vendiendo el kilo). Lo complicado son productos como el fiambre, que se venden por peso y en cada corte se pierde una parte: la calculadora debería ofrecer tomar en cuenta la merma del corte. Debe ser otro panel accesible igual que productos o ventas; sirve para productos ya cargados o para uno suelto. Y al cargar un producto nuevo de forma manual, al poner costo y venta, el formulario muestra automáticamente el porcentaje de ganancia."

## Decisiones

### Confirmadas por el usuario
1. **El costo de los pesables se carga POR KILO** (incluidos los fiambres). La etiqueta del formulario debe decirlo y la documentación debe actualizarse (ver etapa D).
2. **El porcentaje es RECARGO SOBRE EL COSTO**: costo $1000 + 30% = $1300 (no $1428,57, que sería margen sobre la venta).

### Pendientes (el usuario todavía no respondió; la recomendación NO está aprobada)

| # | Pregunta | Recomendación |
|---|---|---|
| P1 | ¿Cómo cargar la merma? | Dos formas (% directo, o peso de la pieza y peso vendible), sin guardarla por ahora |
| P2 | ¿Mismo % para 100 g y 250 g? | El mismo por defecto, con opción de uno distinto para 250 g |
| P3 | ¿Redondear precios? | Opcional, siempre hacia arriba y mostrando el % real |
| P4 | ¿Solo calcular o también guardar/aplicar precios? | Sumar la etapa C, con confirmación y después de aprobar el panel |
| P5 | ¿Commitear los cambios sin commitear antes de empezar? | Sí |
| P6 | ¿Hay algún costo de pesable ya cargado por pieza u horma que corregir? | Sin confirmar. Revisar los costos de pesables existentes antes de dar por buenos los % |

P1 a P4 definen el comportamiento descrito más abajo: lo que ahí figura para esos puntos es la propuesta, a confirmar antes de implementar.

### Diseño UI
El mockup (a cargo de ino) **todavía no existe** y es previo a la interfaz (etapas B2, B3 y C). La lógica pura (A2) y sus tests (B1) no dependen de él.

## Flujo de trabajo del equipo
- **kakashi**: coordina y lleva las preguntas al usuario.
- **ino**: diseño (mockup) y tests de UI.
- **sasuke**: implementa el código.
- **sakura**: tests y auditoría.
- **itachi**: revisión de optimización y estructura.
- Regla de exploración: usar **graphify antes de grep o lectura de código** (`graphify query`, `explain`, `def`, `callers`, `importers`, `outline`, `tests`) y leer solo las líneas que señale. Tras modificar código, correr `graphify update .`.
- Sin commits, push ni despliegue salvo pedido explícito. Seguridad: validar toda entrada (el backend sigue siendo la autoridad), sin secretos en código ni logs, sin dependencias innecesarias.

## 1. Objetivo
- Panel nuevo "Calculadora": a partir del costo y del % de ganancia da el precio de venta. Sirve para un producto cargado o uno suelto, y contempla unitarios, pesables por kilo y fiambres con merma opcional.
- Mostrar en vivo el % de ganancia en el formulario de producto.

**Conclusión:** la v1 se hace solo en el frontend, sin backend nuevo ni migración. `GET /products/suggest` ya devuelve costo, precios y tipo, y `PATCH /products/:codigo` ya permite guardar precios.

## 2. Estado actual

### Cómo se cobra
`backend/src/domain/labelPrice.ts` (`calcLabelPrice`, línea 31); ventas y etiquetas usan el mismo cálculo. La aritmética es en centavos enteros.

| Producto | Precio cargado | Cobro |
|---|---|---|
| Unitario | `precio` | por unidad |
| Pesable sin tramos | `precio` = por kilo | `peso × precio / 1000` |
| Pesable con tramos (Fiambres), menos de 250 g | `precio_100g` | `peso × p100 / 100` (por kilo: ×10) |
| Pesable con tramos, 250 g o más | `precio_250g` | `peso × p250 / 250` (por kilo: ×4) |

- El tramo de 250 g se aplica a **todo** peso desde 250 g hasta 50 kg (`MAX_WEIGHT_G`), proporcional. Cada línea se redondea al centavo. El peso mínimo es 100 g (`MIN_WEIGHT_G`).
- Un unitario de Fiambres se cobra por unidad: los tramos dependen de tipo **y** categoría.

### Unidad del costo en pesables
Decisión confirmada: **por kilo**. El código y la documentación actuales todavía no lo dicen:
- `docs/modelo-de-datos.md:51` dice "costo por unidad", y el stock de los pesables cuenta **piezas** (`docs/ESQUEMA_PROYECTO.md`, cerca de la línea 284).
- La etiqueta del formulario (`frontend/src/components/ProductFormModal.tsx:310`, "Precio del costo (opcional)") no aclara la unidad.
- Los ejemplos de la plantilla (`backend/src/excel/template.ts`, hoja Instrucciones) ya son coherentes con "por kilo": pan a 4500/kg con costo 2500; jamón a 800/100 g con costo 5000. El texto de la columna `costo` (línea 162) no dice la unidad.
- Si algún costo ya se cargó por pieza u horma, el % saldría mal (ver P6).

### Costo opcional
`precio_costo` puede ser `null`. En el formulario, `-` significa sin costo. Vacío, al editar o sumar stock a un existente, **conserva el costo guardado**. Todo cálculo debe tratar el `null` explícitamente (ver `docs/ESQUEMA_PROYECTO.md`, "Riesgos y pendientes: costo opcional", línea 374).

### Puntos de enganche en `frontend/src/`
- `features.ts`, `App.tsx`, `components/Layout.tsx` (arreglo `links`, línea 8).
- `components/ProductFormModal.tsx`: `usesTiers` en la línea 81; campos de precio desde cerca de la línea 300; campo de costo en la línea 310.
- Reutilizables: `hooks/useProductSuggestions.ts`, `hooks/useCategories.ts`, `components/SuggestionList.tsx`, `components/PageHead.tsx`, `formatMoney`, y las clases CSS `.card .form .fila .campo .segmentos .aviso`.

## 3. Diseño y fórmulas

### Porcentaje: recargo sobre el costo (confirmado)
Con costo $1000 y 30%:
- Recargo sobre costo (**el que se usa**): `1000 × 1,30 = $1300` (gana $300).
- Margen sobre venta (descartado): `1000 / 0,70 = $1428,57` (gana $428,57).

### Fórmulas
C = costo por unidad (unitarios) o por kilo (pesables), g = ganancia, m = merma (ambas en fracción).
- Costo efectivo: `CE = C / (1 − m)`
- Precio base: `P = CE × (1 + g)`. Fiambres: `p100 = P / 10`, `p250 = P / 4`
- Inversa: `g = P / CE − 1`. En Fiambres se calcula por tramo, con `p100 × 10` y `p250 × 4`
- Merma por pesaje: `m = 1 − peso vendible / peso comprado`
- Costo desde una compra: `C = total pagado / kilos (o unidades)`

### Ejemplos (sirven como casos de test)

| Caso | Datos | Resultado |
|---|---|---|
| Unitario | costo 900, 30% | $1170 |
| Pan | 10 kg por $25.000 → 2500/kg, 30% | $3250/kg; vendiendo todo gana $7500 |
| Fiambre sin merma | 5000/kg, 30% | 6500/kg → $650/100 g y $1625/250 g |
| Fiambre con merma 10% | pieza de 4 kg a $20.000, 3,6 kg vendibles; CE 5555,56 | 7222,22/kg → $722,22/100 g y $1805,56/250 g; ingreso $26.000 = costo + 30% |
| Ignorar esa merma | vender 3,6 kg a 6500/kg | ingreso $23.400: gana **17%**, no 30% |
| Inversa | costo 5000, tramos 800 y 1900 | 60% y 52%; con merma 10%: 44% y 36,8% |

La merma **divide**, no se suma: sumar 10% al costo daría 7150/kg y quedaría corto.

### Merma en v1 (pendiente P1)
- Casilla "Tener en cuenta la merma", visible para fiambres y apagada por defecto.
- Dos formas de cargarla: porcentaje directo, o peso de la pieza y peso que se llega a vender. La segunda cubre puntas, cuero y cada corte sin contarlos.
- No se persiste.
- Opcional después: estimarla por gramos perdidos por corte (`pérdida / (pérdida + peso del corte)`; 5 g en cortes de 200 g ≈ 2,4%), o guardarla por producto. Guardarla exige migración `006`, validación, DTO, Excel y docs; no se justifica todavía.

### Tramos (pendiente P2)
Un solo % para ambos precios por defecto, con opción de un % distinto para 250 g, porque hoy suele ser más barato por kilo.

### Redondeo (pendiente P3)
Selector "Sin redondear / $10 / $50 / $100", siempre hacia arriba, mostrando el % real resultante. Con merma 10% y $10: $730 (31,4%) y $1810 (30,3%).

### Guardar (pendiente P4)
La calculadora no guarda sola. "Aplicar al producto" y "Crear producto con estos datos" van en una etapa separada (C).

## 4. Comportamiento

### Panel `/calculadora`
1. Selector "Producto cargado / Producto suelto".
   - *Cargado:* buscador con sugerencias. Al elegir, trae costo, tipo y precios, y muestra el precio y el % actuales. Usa tramos si `precio_100g !== null`.
   - *Suelto:* se elige "Por unidad / Por kilo / Fiambre (100 g y 250 g)". No pide nombre ni categoría.
2. Costo directo por unidad o por kilo (según el tipo), o "Calcular desde la compra" (total y cantidad en unidades o kilos).
3. % de ganancia (recargo sobre el costo). En fiambres, además, merma y % de 250 g opcional.
4. Redondeo.
5. Resultado en vivo: precio(s), ganancia en $ por unidad o kilo, costo efectivo si hay merma y % real.

### Casos límite
- Sin costo: avisa "Este producto no tiene costo cargado" y permite escribirlo solo para el cálculo.
- Costo 0: calcula el precio, pero el % se muestra "—".
- Merma válida de 0 a menos de 100. Peso vendible mayor a 0 y no mayor al comprado.
- Ganancia negativa inválida como objetivo. Precio máximo 9.999.999,99.
- Nunca mostrar `NaN` ni `Infinity`.

### % en el formulario de producto (alta, suma de stock y edición)
- Línea de solo lectura junto al costo: "Ganancia: 66,7% ($600 por unidad)" para costo 900 y venta 1500.
- Pesables sin tramos: la ganancia en $ es por kilo.
- Fiambres: "100 g: 60% · 250 g: 52% (sin contar merma)".
- Si el precio es menor al costo: "Pérdida: X%", con estilo de advertencia y sin bloquear el guardado.
- `-`, dato faltante o inválido: no muestra número.
- Costo vacío sobre un existente: usa el guardado y lo aclara ("con el costo guardado: $X").
- La etiqueta indica la unidad: "Precio del costo por kilo" en pesables.

## 5. Etapas y criterios de hecho

**0. Previo (kakashi + usuario).** Responder las decisiones pendientes y resolver los cambios sin commitear (46 entradas en `git status` al planificar). Se recomienda que el usuario los commitee antes. Si no, sasuke edita encima sin revertir ni reformatear.
*Hecho:* P1 a P5 respondidas y P6 verificada.

**A. En paralelo**
- **A1, ino:** mockup del panel (los tres tipos, merma, sin costo, resultado) y de la línea del formulario, en modo claro, oscuro y a 375 px. Con cuarta entrada en el menú móvil y sin que el botón "+" tape el resultado.
  *Hecho:* aprobado por el usuario.
- **A2, sasuke:** crear `frontend/src/utils/ganancia.ts`, funciones puras sin React:
  - lectura de importes con las reglas de `parseMoney` del backend (coma o punto, hasta 2 decimales, sin separador de miles);
  - costo efectivo, merma por pesaje, precio por kilo de cada tramo, precio sugerido, ganancia obtenida y redondeo;
  - devolver `null` si no se puede calcular y redondear al centavo solo al final. El redondeo hacia arriba no debe subir un escalón por error de coma flotante.
  - *Hecho:* reproduce la tabla de ejemplos.

**B. Después de A2; la interfaz, además, después de A1**
- **B1, sakura (en paralelo con B2/B3):** `frontend/src/utils/ganancia.test.ts` con la tabla, nulos, costo 0, merma 0/99/100, redondeos exactos (650 a $10 sigue en 650), coma decimal, y límite de 249/250 g coherente con `calcLabelPrice`.
  *Hecho:* tests en verde.
- **B2, sasuke:** % en `ProductFormModal.tsx`, respetando el candado de stock ya modificado, y etiqueta del costo con la unidad ("por kilo" en pesables).
  *Hecho:* el formulario muestra lo descrito en la sección 4 en alta, suma de stock y edición.
- **B3, sasuke:** `pages/Calculadora.tsx`; flag `calculadora` en `features.ts`; ruta en `App.tsx`; enlace en `Layout.tsx`; estilos en `index.css` con las variables existentes.
  *Hecho:* panel accesible desde el menú, conforme al mockup y a la sección 4.
- B2 y B3 los hace el mismo agente en serie: ambos pueden tocar `index.css`.

**C. Opcional, después de B3 (sasuke; depende de P4)**
- "Aplicar al producto": confirmación con antes/después y `editProduct` solo con los precios que correspondan, más `precio_costo` si cambió. Luego `notifyProductsChanged()`. Un producto viejo sin categoría dará error 400: mostrar que hay que editarlo primero.
- "Crear producto con estos datos": abrir `ProductFormModal` con una prop nueva de valores iniciales.
*Hecho:* se guarda solo tras confirmar, sin cambiar stock ni borrar el costo.

**D. Cierre, en paralelo**
- **ino:** tests de componente del formulario y del panel, y e2e mock. `frontend/e2e/helpers.ts` hoy solo simula la categoría Lacteos: hay que sumar Fiambres con `tramos: true`.
- **sakura:** auditoría. Si se hace C, test de integración de que el PATCH de precios no cambia stock ni borra el costo.
- **itachi:** revisión de duplicación y estructura.
- **sasuke:** actualizar la documentación para reflejar el costo por kilo en pesables y el panel nuevo:
  - `docs/modelo-de-datos.md` (línea 51, `precio_costo`; y `unit_cost`, línea 75);
  - `docs/api.md` (descripción de `precio_costo`);
  - `docs/ESQUEMA_PROYECTO.md` y `docs/frontend.md`;
  - `docs/carga-productos.md` (formulario y columna `costo`);
  - texto de la hoja Instrucciones en `backend/src/excel/template.ts` (línea 162).
  - Al final, `graphify update .`.

### Criterios de hecho globales
- Los ejemplos dan exactamente esos valores en el panel, y el formulario muestra el mismo % para los mismos datos.
- Sin la etapa C, la calculadora no hace ninguna escritura a la API.
- Desde `frontend/`: `npm test`, `npm run lint`, `npm run build` y `npm run test:e2e` en verde. Con C o cambios en la plantilla, también los tests del backend.
- Revisado en claro, oscuro y 375 px.

## 6. Riesgos
- **Costos ya cargados por pieza:** % incorrectos sin error visible. Mitigación: etiqueta con la unidad y revisión de los costos de pesables existentes (P6).
- **Mezcla con cambios sin commitear** en `ProductFormModal.tsx`, `Layout.tsx` e `index.css`.
- **% del formulario en fiambres optimista**, porque no incluye merma: por eso lleva la aclaración.
- **Libro de stock:** `unit_cost` copia el costo del producto. Como el costo es por kilo y el stock de pesables son piezas, un futuro reporte no puede multiplicar uno por otro. Al planificar no se encontró ningún cálculo que lo haga.
- **Despliegue:** sin migración; alcanza con recompilar el frontend (si se cambia el texto de la plantilla Excel, también el backend).
