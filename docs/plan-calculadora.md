# Plan: calculadora de ganancias (Don Antonio)

> **Estado: PLANIFICADO, sin implementar. En el repositorio no hay bocetos ni mockup del panel; la implementación sigue SIN AUTORIZAR: no empezar hasta que el usuario lo asigne.**
> Fecha: 2026-12-22. Plan base elaborado por shikamaru (solo lectura: no se modificaron archivos ni se corrieron tests). Este documento es autosuficiente: no hace falta haber visto la conversación. Referencias al código revisadas el 2026-12-26.

Las rutas son relativas a `C:\Users\Tomi\OneDrive\Escritorio\M te ama\Don Antonio\`. **Las líneas citadas son del árbol de trabajo sin commitear del 2026-12-26**: antes de editar, confirmarlas con graphify, porque pueden haberse corrido.

## 0. Pedido original del usuario

> "Necesitamos implementar una calculadora de gastos que sirva para que, al cargar el costo de un posible producto, el cliente pueda indicar el porcentaje de ganancias a sacarle. Para los productos unitarios es simple: la ganancia se atribuye a esa unidad en base a su costo. Para los pesables que no sean fiambres también: la ganancia se carga sobre la venta del kilo (si se compran 10 kilos de pan, calcular para obtener 30% vendiendo el kilo). Lo complicado son productos como el fiambre, que se venden por peso y en cada corte se pierde una parte: la calculadora debería ofrecer tomar en cuenta la merma del corte. Debe ser otro panel accesible igual que productos o ventas; sirve para productos ya cargados o para uno suelto. Y al cargar un producto nuevo de forma manual, al poner costo y venta, el formulario muestra automáticamente el porcentaje de ganancia."

## Decisiones

### Confirmadas por el usuario
1. **El costo de los pesables se carga POR KILO** (incluidos los fiambres). La etiqueta del formulario debe decirlo y la documentación debe actualizarse (ver etapa D).
2. **El porcentaje es RECARGO SOBRE EL COSTO**: costo $1000 + 30% = $1300 (no $1428,57, que sería margen sobre la venta).
3. **La merma la escribe el usuario directamente como porcentaje.** No hay otra forma de cargarla.
4. **En fiambres, cada precio (100 g y 250 g) tiene su propio % de ganancia**, no uno compartido. Por cada uno se muestra el precio de venta y el precio por kilo que queda (×10 en los dos: ambos precios son por 100 g; el de 250 g es el que se aplica llevando 250 g o más).

### Pendientes (el usuario todavía no respondió; la recomendación NO está aprobada)

| # | Pregunta | Recomendación |
|---|---|---|
| P3 | ¿Redondear precios? | Opcional, siempre hacia arriba y mostrando el % real |
| P4 | ¿Solo calcular o también guardar/aplicar precios? | Sumar la etapa C, con confirmación y después de aprobar el panel |
| P5 | ¿Commitear los cambios sin commitear antes de empezar? | Sí |
| P6 | ¿Hay algún costo de pesable ya cargado por pieza u horma que corregir? | Sin confirmar. Revisar los costos de pesables existentes antes de dar por buenos los % |
| P7 | ¿El precio por kilo de un fiambre se calcula antes o después de redondear el precio por 100 g a centavos? Con merma 10% y 60%: antes, 8888,89; después, 8888,90 (que es lo que se cobraría con $888,89 cada 100 g) | Sin decidir |

P3 y P4 definen el comportamiento descrito más abajo: lo que ahí figura para esos puntos es la propuesta, a confirmar antes de implementar.

### Diseño UI
El mockup (a cargo de ino) es previo a la interfaz; al 2026-12-26 **no hay ninguno en el repositorio** (confirmar con ino si existe fuera de él). Es requisito de las etapas B2, B3 y C. La lógica pura (A2) y sus tests (B1) no dependen de él.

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
`backend/src/domain/labelPrice.ts` (`calcLabelPrice`, línea 32); ventas y etiquetas usan el mismo cálculo. La aritmética es en centavos enteros.

| Producto | Precio cargado | Cobro |
|---|---|---|
| Unitario | `precio` | por unidad |
| Pesable sin tramos | `precio` = por kilo | `peso × precio / 1000` |
| Pesable con tramos (Fiambres), menos de 250 g | `precio_100g` | `peso × p100 / 100` (por kilo: ×10) |
| Pesable con tramos, 250 g o más | `precio_250g` (también por 100 g) | `peso × p250 / 100` (por kilo: ×10) |

- El tramo de 250 g se aplica a **todo** peso desde 250 g hasta 50 kg (`MAX_WEIGHT_G`), proporcional. Cada línea se redondea al centavo. El peso mínimo es 100 g (`MIN_WEIGHT_G`).
- Un unitario de Fiambres se cobra por unidad: los tramos dependen de tipo **y** categoría.

### Unidad del costo en pesables
Decisión confirmada: **por kilo**. El código y la documentación actuales todavía no lo dicen:
- `docs/modelo-de-datos.md:51` dice "costo por unidad", y el stock de los pesables cuenta **piezas** (`docs/ESQUEMA_PROYECTO.md`, cerca de la línea 284).
- La etiqueta del formulario (`frontend/src/components/ProductFormModal.tsx:417`, "Precio del costo (opcional)", con una ayuda debajo sobre vacío y `-`) no aclara la unidad.
- Los ejemplos de la plantilla (`backend/src/excel/template.ts`, hoja Instrucciones) ya son coherentes con "por kilo": pan a 4500/kg con costo 2500; jamón a 800/100 g con costo 5000. El texto de la columna `costo` (línea 162) no dice la unidad.
- Si algún costo ya se cargó por pieza u horma, el % saldría mal (ver P6).

### Costo opcional
`precio_costo` puede ser `null`. En el formulario, `-` significa sin costo. Vacío, al editar o sumar stock a un existente, **conserva el costo guardado**. Todo cálculo debe tratar el `null` explícitamente (ver `docs/ESQUEMA_PROYECTO.md`, "Riesgos y pendientes: costo opcional", línea 374).

### Puntos de enganche en `frontend/src/`
- `features.ts`, `App.tsx`, `components/Layout.tsx` (arreglo `links`, línea 8).
- `components/ProductFormModal.tsx`: `usesTiers` en la línea 104; `hasChanges` (detección de cambios) en la línea 110; `textField` (rótulo, ayuda y error enlazados) en la línea 279; campos de precio entre las líneas 405 y 413; campo de costo en la línea 417.
- `components/Modal.tsx`: retiene y devuelve el foco, con varios abiertos el teclado lo atiende el de arriba, y `bloqueado` impide cerrar mientras se guarda.
- Reutilizables: `parseMoneyText` (`utils/format.ts`, línea 18), `hooks/useProductSuggestions.ts`, `hooks/useCategories.ts`, `components/SuggestionList.tsx`, `components/PageHead.tsx`, `formatMoney`, y las clases CSS `.card .form .fila .campo .segmentos .aviso`.

## 3. Diseño y fórmulas

### Porcentaje: recargo sobre el costo (confirmado)
Con costo $1000 y 30%:
- Recargo sobre costo (**el que se usa**): `1000 × 1,30 = $1300` (gana $300).
- Margen sobre venta (descartado): `1000 / 0,70 = $1428,57` (gana $428,57).

### Fórmulas
C = costo por unidad (unitarios) o por kilo (pesables), g = ganancia, m = merma (ambas en fracción).
- Costo efectivo: `CE = C / (1 − m)`
- Precio base: `P = CE × (1 + g)`. Fiambres, con un % propio por tramo (g100, g250): `p100 = CE × (1 + g100) / 10`, `p250 = CE × (1 + g250) / 10` (los dos precios son por 100 g); el precio por kilo que queda es `p100 × 10` y `p250 × 10`
- Inversa: `g = P / CE − 1`. En Fiambres se calcula por tramo, con `p100 × 10` y `p250 × 10`
- Costo desde una compra: `C = total pagado / kilos (o unidades)`

### Ejemplos (sirven como casos de test)

| Caso | Datos | Resultado |
|---|---|---|
| Unitario | costo 900, 30% | $1170 |
| Pan | 10 kg por $25.000 → 2500/kg, 30% | $3250/kg; vendiendo todo gana $7500 |
| Fiambre sin merma | 5000/kg, 100 g 60%, 250 g 30% | $800/100 g (8000/kg) y, desde 250 g, $650/100 g (6500/kg) |
| Fiambre con merma 10% | 5000/kg, 100 g 60%, 250 g 30%; CE 5555,56 | $888,89/100 g (8888,89/kg) y, desde 250 g, $722,22/100 g (7222,22/kg) |
| Ignorar esa merma | 4 kg a $20.000, merma 10% (se venden 3,6 kg) a 6500/kg | ingreso $23.400: gana **17%**, no 30% |
| Inversa | costo 5000, precios 800 y 760 (ambos por 100 g) | 60% y 52%; con merma 10%: 44% y 36,8% |

La merma **divide**, no se suma: sumar 10% al costo daría 7150/kg y quedaría corto.

### Merma en v1 (confirmada)
- Casilla "Tener en cuenta la merma", visible para fiambres y apagada por defecto.
- El usuario escribe directamente el porcentaje.
- No se persiste.
- Opcional después: guardarla por producto. Exige migración `006`, validación, DTO, Excel y docs; no se justifica todavía.

### Tramos (confirmado)
Un % de ganancia propio para el precio de menos de 250 g y otro para el de 250 g o más; los dos precios son por 100 g. Cada uno muestra su precio de venta y el precio por kilo resultante.

### Redondeo (pendiente P3)
Selector "Sin redondear / $10 / $50 / $100", siempre hacia arriba, mostrando el % real resultante. Con merma 10%, 100 g al 60%, 250 g al 30% y $10: $890/100 g (60,2%) y $730/100 g desde 250 g (31,4%).

### Guardar (pendiente P4)
La calculadora no guarda sola. "Aplicar al producto" y "Crear producto con estos datos" van en una etapa separada (C).

## 4. Comportamiento

### Panel `/calculadora`
1. Selector "Producto cargado / Producto suelto".
   - *Cargado:* buscador con sugerencias. Al elegir, trae costo, tipo y precios, y muestra el precio y el % actuales. Usa tramos si `precio_100g !== null`.
   - *Suelto:* se elige "Por unidad / Por kilo / Fiambre (100 g y 250 g)". No pide nombre ni categoría.
2. Costo directo por unidad o por kilo (según el tipo), o "Calcular desde la compra" (total y cantidad en unidades o kilos).
3. % de ganancia (recargo sobre el costo). En fiambres, un % para 100 g y otro para 250 g, más la merma opcional.
4. Redondeo.
5. Resultado en vivo: precio(s) (en fiambres, cada uno con su precio por kilo), ganancia en $ por unidad o kilo, costo efectivo si hay merma y % real.

### Casos límite
- Sin costo: avisa "Este producto no tiene costo cargado" y permite escribirlo solo para el cálculo.
- Costo 0: calcula el precio, pero el % se muestra "—".
- Merma válida de 0 a menos de 100.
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

**0. Previo (kakashi + usuario).** Responder las decisiones pendientes y resolver los cambios sin commitear: al 2026-12-26 siguen sin commitear (52 entradas en `git status`, con el ajuste de precios de fiambres y las mejoras del formulario y los modales). Se recomienda que el usuario los commitee antes. Si no, sasuke edita encima sin revertir ni reformatear.
*Hecho:* P3 a P5 y P7 respondidas y P6 verificada.

**A. En paralelo**
- **A1, ino:** mockup del panel (los tres tipos, merma, sin costo, resultado) y de la línea del formulario, en modo claro, oscuro y a 375 px. Con cuarta entrada en el menú móvil y sin que el botón "+" tape el resultado.
  *Hecho:* aprobado por el usuario.
- **A2, sasuke:** crear `frontend/src/utils/ganancia.ts`, funciones puras sin React:
  - lectura de importes: **reutilizar** `parseMoneyText` de `utils/format.ts` (coma o punto, hasta 2 decimales, sin separador de miles), sin reescribirla. No controla el precio máximo (9.999.999,99): eso se valida aparte;
  - costo efectivo, precio por kilo de cada tramo, precio sugerido, ganancia obtenida y redondeo;
  - devolver `null` si no se puede calcular y redondear al centavo solo al final (el precio por kilo de los fiambres depende de P7). El redondeo hacia arriba no debe subir un escalón por error de coma flotante.
  - *Hecho:* reproduce la tabla de ejemplos.

**B. Después de A2; la interfaz, además, después de A1**
- **B1, sakura (en paralelo con B2/B3):** `frontend/src/utils/ganancia.test.ts` con la tabla, nulos, costo 0, merma 0/99/100, redondeos exactos (650 a $10 sigue en 650), coma decimal, y límite de 249/250 g coherente con `calcLabelPrice`.
  *Hecho:* tests en verde.
- **B2, sasuke:** % en `ProductFormModal.tsx`, respetando el candado de stock ya modificado, y etiqueta del costo con la unidad ("por kilo" en pesables).
  A respetar del formulario actual:
  - Todo campo editable nuevo debe entrar en la detección de cambios de "¿Cerrar sin guardar?" (`hasChanges`: hoy compara las claves de `EMPTY_FORM` contra `baseline`, más el stock desbloqueado y la categoría nueva; un estado fuera de `form` hay que sumarlo a mano). La línea del % es calculada y de solo lectura: no cuenta.
  - Mientras guarda no se puede cerrar (`bloqueado`).
  - Los campos se arman con `textField` (`label`, ayuda y error con `aria-describedby`); no alterar el foco inicial en *Nombre*, el foco al primer error ni el de después de guardar.
  - Cambiar el rótulo del costo en pesables obliga a revisar los tests que lo buscan por texto.
  *Hecho:* el formulario muestra lo descrito en la sección 4 en alta, suma de stock y edición.
- **B3, sasuke:** `pages/Calculadora.tsx`; flag `calculadora` en `features.ts`; ruta en `App.tsx`; enlace en `Layout.tsx`; estilos en `index.css` con las variables existentes.
  *Hecho:* panel accesible desde el menú, conforme al mockup y a la sección 4.
- B2 y B3 los hace el mismo agente en serie: ambos pueden tocar `index.css`.

**C. Opcional, después de B3 (sasuke; depende de P4)**
- "Aplicar al producto": confirmación con antes/después y `editProduct` solo con los precios que correspondan, más `precio_costo` si cambió. Luego `notifyProductsChanged()`. Un producto viejo sin categoría dará error 400: mostrar que hay que editarlo primero.
- "Crear producto con estos datos": abrir `ProductFormModal` con una prop nueva de valores iniciales. Esos valores entran en la detección de cambios; definir si al abrir ya cuentan como cambios sin guardar (si solo se copian a `baseline`, cerrar no pregunta).
- La confirmación usa `Modal` (foco retenido y devuelto) con `bloqueado` mientras guarda.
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
- En fiambres, el panel usa un % por cada precio y muestra ambos precios de venta con su precio por kilo.
- Los ejemplos dan exactamente esos valores en el panel, y el formulario muestra el mismo % para los mismos datos.
- Sin la etapa C, la calculadora no hace ninguna escritura a la API.
- Desde `frontend/`: `npm test`, `npm run lint`, `npm run build` y `npm run test:e2e` en verde. Con C o cambios en la plantilla, también los tests del backend.
- Revisado en claro, oscuro y 375 px.

## 6. Riesgos
- **Costos ya cargados por pieza:** % incorrectos sin error visible. Mitigación: etiqueta con la unidad y revisión de los costos de pesables existentes (P6).
- **Mezcla con cambios sin commitear** (al 2026-12-26) en `ProductFormModal.tsx`, `Modal.tsx`, `utils/format.ts` e `index.css`, entre otros.
- **% del formulario en fiambres optimista**, porque no incluye merma: por eso lleva la aclaración.
- **Libro de stock:** `unit_cost` copia el costo del producto. Como el costo es por kilo y el stock de pesables son piezas, un futuro reporte no puede multiplicar uno por otro. Al planificar no se encontró ningún cálculo que lo haga.
- **Despliegue:** sin migración; alcanza con recompilar el frontend (si se cambia el texto de la plantilla Excel, también el backend).
