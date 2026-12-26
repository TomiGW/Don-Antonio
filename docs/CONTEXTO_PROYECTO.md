> **Estado actual del proyecto:** ver [`../README.md`](../README.md) (qué está implementado hoy). Este documento conserva el contexto original y las decisiones de diseño; las secciones de *entidades sugeridas* y *endpoints* son anteriores a la implementación: el modelo real está en [`modelo-de-datos.md`](modelo-de-datos.md) y [`api.md`](api.md).

# Don Antonio — Contexto del proyecto (para backend y frontend)

> Documento de traspaso. Resume los requisitos del cliente (`context.md`), las decisiones de diseño tomadas y el mock en Figma. Todo lo marcado como **[Supuesto]** o **[Sugerencia]** no fue pedido por el cliente: confirmarlo antes de darlo por cerrado.

## 1. Qué es el proyecto

**Don Antonio** es un local familiar de fiambres y almacén (alimentos caseros, venta al por menor) ubicado en **Marítimo, Argentina**.

Se necesita un **sitio web de administración** para registrar ventas y compras (ingresos de stock) y llevar el **control de stock** de los productos.

- Idioma de la interfaz: **español (Argentina)**. Moneda: pesos argentinos (`$ 4.862.300`, separador de miles con punto y decimales con coma).
- Zona horaria: `America/Argentina/Buenos_Aires`
- Es una app de uso interno (la usa el dueño / personal del local), no una tienda pública.

## 2. Alcance: páginas y funcionalidades

Barra superior en **todas** las páginas: **buscador general** (productos, ventas/tickets, distribuidores) **[Supuesto sobre qué entidades busca; el cliente solo pidió "un buscador general"]**.

Boton de añadir en **todas** las paginas en la esquina inferior derecha, dicho boton muestra las opciones de: Añadir un nuevo producto, Cargar varios productos o Generar una nueva etiqueta (ver `etiquetas.md`)

### 2.1 Panel principal (dashboard)
- **Métricas de ventas del mes** actual y su **comparativa con el mes anterior**.
- **Ranking de productos más vendidos**, filtrable por **última semana / mes / año**.
- **Contenedor de productos destacados** (slider/carrusel): productos **fijados por el usuario**, mostrando el **stock actual** de cada uno.

### 2.2 Ventas
- Listado de **todas las ventas realizadas**.
- Vista de **detalle de una venta** por su **número identificador**: ticket o factura generada y los productos vendidos.

### 2.3 Productos (página de apoyo)
No está en `context.md`; se agregó en el mock porque los datos de producto necesitan una vista. 
Listado con todos los productos cargados en el sistema, cuenta con la opcion de eliminar o editar un producto en particual (dentro del label del producto) o eliminar multiples productos (habilitando la opcion de seleccionar multiples para luego eliminarlos).

## 3. Modelo de datos (según el cliente)

### Producto (a la venta)
- Nombre del producto
- Foto del producto (si corresponde)
- Codigo del producto (unico e inrrepetible)
- Pesable o unitario
- Precio ->
    * En caso de ser Pesable debe de aparecer 2 campos de precio:
      + Uno que sea para los 100 gr
      + Uno que sea para llevando 250 gr o más (también por cada 100 gr)
    * En caso de ser Unitaro, un unico campo de precio
- Stock disponible
- Fecha del último ingreso de stock

Respecto al precio para los productos pesables:
  * Existen 2 valores porque va a depender de si la venta se realiza con un pedido mayor a 250 gr o menor a este, en base a eso se define un valor u otro. Los dos valores son por cada 100 gr (total = peso × precio / 100).
  * Para no cargar 2 productos iguales pero con diferente precio, se va a guardar en todos los prodcutos pesables esta distincion
  * A la hora de realizar una venta, el sistema debe de calcular segun el pedido pasado el precio a utilizar.

### Ticket (venta)
- Foto / PDF del ticket digital
- Hora y fecha
- Lista de productos vendidos
- Precio final del ticket

### Ingreso de stock (carga de stock)
- Nombre y marca del producto ingresado
- Fecha del ingreso
- Precio de costo (opcional; vacio = no se informa, "-" = dejar sin costo)
- Pesable o unitario
- Precio de venta ->
  * En caso de ser Pesable debe de aparecer 2 campos de precio:
      + Uno que sea para los 100 gr
      + Uno que sea para llevando 250 gr o más (también por cada 100 gr)
    * En caso de ser Unitaro, un unico campo de precio
- Distribuidor
- (Además, por la descripción de la página 2.3: **cantidad** ingresada)

## 4. Reglas de negocio (explícitas del cliente)

1. **Productos únicos:** no se puede cargar dos veces el mismo producto, **salvo que se indique que es una oferta**.
2. **Ingresos de stock no únicos:** puede haber **múltiples ingresos de un mismo producto**; lo que los diferencia es el **distribuidor** y la **fecha y hora**.
3. **Tickets únicos** por su identificador (número de ticket).

## 5. Entidades sugeridas **[Sugerencia — diseño derivado, no pedido]**

| Entidad | Campos principales | Notas |
|---|---|---|
| `Product` | id, name, photo_url, price, unit (u./kg/frasco), is_offer, base_product_id (nullable), is_pinned, active | Unicidad de `name` **excepto** cuando `is_offer = true` (ej.: "Queso cremoso · OFERTA" enlazado al producto base). |
| `Distributor` | id, name | Se usa en los ingresos de stock. |
| `StockEntry` | id, product_id, distributor_id, quantity, unit_cost, entered_at | Muchos por producto. Sin unicidad por producto. |
| `Sale` (ticket) | id, ticket_number (único), sold_at, total, ticket_file_url (imagen/PDF) | `ticket_number` con formato tipo `T-004821`. |
| `SaleItem` | id, sale_id, product_id, quantity, unit_price, subtotal | Guardar el precio al momento de la venta. |

Puntos a decidir:
- **Stock disponible** = suma de cantidades ingresadas − suma de cantidades vendidas. Puede calcularse al vuelo o mantenerse denormalizado en `Product`. **[Decidir]**
- **"Último ingreso"** del producto = `max(entered_at)` de sus `StockEntry`.
- **Unidades de medida:** el mock mezcla kg, unidades y frascos (ej.: `42 kg`, `34 u.`, `27 frascos`). Hay que definir si la cantidad admite decimales. **[Supuesto: sí, para productos por peso]**
- **Stock bajo:** el mock muestra una etiqueta "Bajo" / "Normal". Falta definir el umbral (por producto o global). **[Pendiente]**
- **Ranking y métricas:** se calculan sobre `SaleItem`/`Sale` por rango de fechas (semana, mes, año). Comparativa mensual = mes actual vs. mes anterior (en %).
- **Cómo se crean las ventas:** el cliente no aclaró si las ventas se registran desde la app (punto de venta) o se importan/cargan con el ticket ya emitido. El mock **solo muestra consulta de ventas**, no un flujo de alta. **[Pregunta abierta, ver §9]**

## 6. Diseño

### Mock en Figma
**https://www.figma.com/design/ZJ59ZvfQZBD7DYpyekeZiH** — archivo "Don Antonio - Mock App Web".

- Página **"Pantallas"**: 4 frames de escritorio de 1440 px de ancho:
  1. `01 · Panel principal`
  2. `02 · Ventas` (listado + detalle del ticket seleccionado)
  3. `03 · Ingresos de stock` (historial + formulario de carga)
  4. `04 · Productos` (grilla de tarjetas + filtros)
- Página **"Sistema"**: componentes base (botón primario, secundario y de acento; chip activo e inactivo).
- Es un mock **estático**: sin prototipo ni flujos entre pantallas. Es solo versión escritorio; no hay diseño responsive/móvil.

### Estilo
**Cálido y artesanal, evitando el típico esquema de tonos tierra y rojo ladrillo.** Fondo crema, verde bosque como color principal, mostaza como acento, ciruela para alertas/destacados.

### Paleta (también como variables de Figma en la colección "Don Antonio / Colores")

| Token | Hex | Uso |
|---|---|---|
| `crema` | `#F7F1E3` | Fondo general |
| `superficie` | `#FFFDF7` | Tarjetas y paneles |
| `tinta` | `#2B2A24` | Texto principal |
| `apagado` | `#7A7566` | Texto secundario |
| `linea` | `#E6DCC3` | Bordes y divisores |
| `bosque` | `#23483A` | Primario: sidebar, botones, barras |
| `salvia` | `#DCE8D8` | Estado "stock normal", fondos suaves |
| `mostaza` | `#E3A82B` | Acento, ítem activo del menú, CTA secundarios |
| `mostazaSuave` | `#F8E7B5` | Selección de fila, etiqueta de oferta |
| `ciruela` | `#7B2D4E` | Estado "stock bajo", avatar |
| `ciruelaSuave` | `#F1D9E3` | Fondo de etiqueta "stock bajo" |

Nota de accesibilidad: el texto mostaza sobre `mostazaSuave` (iniciales de las tarjetas de producto) tiene poco contraste; conviene oscurecerlo al implementar.

### Tipografía (Google Fonts)
- Títulos y cifras destacadas: **Fraunces** (SemiBold).
- Texto de interfaz: **DM Sans** (Regular, Medium, SemiBold).

### Estructura de layout
- **Sidebar fija** a la izquierda (248 px, fondo `bosque`): logo "Don Antonio / FIAMBRES Y ALMACÉN", navegación (Panel principal, Ventas, Ingresos de stock, Productos) y bloque "Local familiar · Marítimo, Argentina" al pie. Ítem activo en mostaza.
- **Contenido principal**: barra superior (buscador ancho, píldora con el mes, avatar), título de página en Fraunces con subtítulo, y luego el contenido.
- Bordes redondeados generosos (tarjetas ~20 px, botones ~10 px, chips y buscador en píldora).

### Detalle por pantalla
- **Panel principal:** 4 tarjetas de métricas (ventas del mes —tarjeta destacada en verde—, mes anterior, tickets del mes, ticket promedio); gráfico de barras agrupadas por semana (mes actual vs. anterior); ranking de 5 productos con barra de progreso y chips de filtro (Última semana / Mes / Año); slider de productos destacados con foto, nombre, stock y etiqueta de estado, con flechas ‹ ›.
- **Ventas:** tabla con N° de ticket, fecha y hora, cantidad de ítems y total, con chips de filtro (Hoy / Semana / Mes); panel lateral con el detalle de la venta seleccionada: estado, ticket digital (representación del PDF/foto con ítems y total) y botones "Ver ticket / factura" y "Descargar PDF".
- **Ingresos de stock:** tabla con stock ingresado, fecha y hora, distribuidor, cantidad y costo (el costo es opcional); nota que recuerda que un mismo producto puede tener varios ingresos; formulario lateral "Cargar nuevo stock" (nombre, fecha, hora, cantidad, precio de costo, distribuidor) con "Guardar ingreso" y "Cancelar".
- **Productos:** chips de categoría (Todos, Fiambres, Quesos, Almacén, Panificados, Ofertas — **categorías inventadas en el mock, no pedidas**); grilla de tarjetas con foto, nombre, precio, stock, etiqueta (Normal / Bajo / Oferta) y último ingreso.

> Los **datos del mock son ficticios** (productos, precios, montos, distribuidores). Las fotos de producto son bloques de color con iniciales, a reemplazar por fotos reales.

## 7. Stack **[Sugerencia — el cliente no definió tecnología]**

No hay stack decidido. Decidir con el usuario antes de empezar. Una opción razonable para una app de administración pequeña:
- **Frontend:** SPA/SSR con React (Next.js o Vite) + CSS por variables/tokens (los colores de §6 mapean 1:1 a variables CSS).
- **Backend:** API REST (Node/NestJS, Python/FastAPI o similar).
- **Base de datos:** PostgreSQL (el modelo es relacional).
- **Archivos:** almacenamiento de objetos o disco para fotos de producto y tickets (imagen/PDF).
- **Gráficos:** librería de charts simple para las barras del dashboard.

## 8. Endpoints / capacidades que el frontend va a necesitar **[Sugerencia]**

- Dashboard: ventas del mes y del mes anterior (+ variación %), tickets y ticket promedio, ranking de productos por rango (`week|month|year`), productos destacados con stock.
- Productos: listar (con filtros y búsqueda), crear, editar, fijar/desfijar como destacado, marcar oferta. Validar unicidad de nombre salvo ofertas.
- Ventas: listar (filtros por rango de fecha), obtener detalle por número de ticket, descargar el archivo del ticket.
- Ingresos de stock: listar, crear (producto/nombre, fecha y hora, cantidad, costo, distribuidor). Listar/crear distribuidores.
- Búsqueda general: un endpoint que consulte productos, tickets y distribuidores.

## 9. Preguntas abiertas para el cliente

1. ¿Las **ventas se registran dentro de la app** (con un flujo de caja/POS) o se cargan/importan ya hechas con su ticket? El mock solo las consulta.
2. ¿El **ticket/factura** lo genera el sistema o es un archivo que se sube (foto/PDF)? El cliente habla de "foto/pdf del ticket digital" y "ticket o factura generada".
3. ¿Hay **autenticación y roles** (dueño, empleados)? No se mencionó.
4. ¿Cómo se maneja el **stock negativo** o las ventas sin stock suficiente?
5. **Unidades de medida** (kg, unidades, frascos) y si la cantidad admite decimales.
6. **Umbral de "stock bajo"** (por producto o global).
7. ¿Existen **categorías** de producto? El mock las usa pero el cliente no las pidió.
8. **Ofertas:** ¿son un producto duplicado con otro precio (como se asumió) o un descuento sobre el producto base?
9. ¿Se necesita **responsive/móvil** o solo escritorio?
10. ¿Se registra el **costo** para calcular margen/ganancia? Hoy el costo solo vive en los ingresos de stock. Actualizacion: el `precio_costo` del producto pasó a ser **opcional** (puede ser NULL), por lo que cualquier margen/ganancia debe tratar el costo ausente explícitamente.

## 10. Archivos del proyecto

- `context.md` — requisitos originales del cliente (fuente de verdad del alcance).
- `CONTEXTO_PROYECTO.md` — este documento.
- Mock en Figma — enlace en §6.
