# Don Antonio

Sitio web de administración para **Don Antonio**, un local familiar de fiambres y almacén en Marítimo, Argentina. Sirve para registrar ventas y compras (ingresos de stock) y llevar el control de stock de los productos.

Es una app de uso interno, para el dueño y el personal del local. No es una tienda pública.

- **Idioma:** español (Argentina)
- **Moneda:** pesos argentinos (`$ 4.862.300`)
- **Zona horaria:** `America/Argentina/Buenos_Aires`

## Funcionalidades

Todas las páginas tienen una barra superior con un buscador general.

| Página | Qué hace |
|---|---|
| **Panel principal** | Métricas de ventas del mes y comparativa con el mes anterior. Ranking de productos más vendidos (última semana, mes o año). Slider de productos destacados con su stock actual. |
| **Ventas** | Listado de todas las ventas. Detalle de cada venta por número de ticket, con el ticket o factura y los productos vendidos. |
| **Ingresos de stock** | Listado de ingresos. Carga manual de nuevo stock con precio de costo, fecha, cantidad y distribuidor. |
| **Productos** | Catálogo con alta, edición y marcado de "destacado". Esta página no la pidió el cliente y hay que confirmarla con él. |

## Modelo de datos

- **Producto:** nombre, foto, precio, stock disponible y fecha del último ingreso.
- **Ticket (venta):** foto o PDF del ticket, fecha y hora, productos vendidos y precio final.
- **Ingreso de stock:** nombre del stock, fecha y hora, precio de costo, distribuidor y cantidad.

### Reglas de negocio

1. No se puede cargar dos veces el mismo producto, salvo que sea una oferta.
2. Un mismo producto puede tener varios ingresos de stock. Se distinguen por distribuidor y fecha/hora.
3. Cada ticket es único por su número.

## Diseño

Mock en Figma: https://www.figma.com/design/ZJ59ZvfQZBD7DYpyekeZiH

El mock es estático y solo de escritorio (1440 px). Tiene 4 pantallas: Panel principal, Ventas, Ingresos de stock y Productos.

- **Estilo:** cálido y artesanal.
- **Paleta:** fondo crema `#F7F1E3`, verde bosque `#23483A` como color principal, mostaza `#E3A82B` como acento y ciruela `#7B2D4E` para alertas.
- **Tipografía:** Fraunces para títulos y DM Sans para la interfaz.

## Decisiones tomadas

- **Ventas:** se registran automáticamente desde un flujo de caja/POS. La ticketera genera la factura y la venta se registra en la app a partir de ella.
- **Ticket/factura:** lo genera la ticketera, no el sistema. El flujo de comunicación entre la ticketera y la app se define más adelante.
- **Autenticación:** un único usuario administrador, con autenticación por tokens y siguiendo las buenas prácticas de seguridad para contraseñas y sesiones.
- **Categorías:** cada producto nuevo se carga con una o más categorías. Son únicas y no distinguen mayúsculas, minúsculas ni acentos, para evitar duplicados por errores de tipeo.
- **Responsive:** la interfaz tiene que funcionar en celulares, principalmente Android.
- **Arquitectura:** monolito, no microservicios.
- **Foco actual:** el frontend, en React.

## Pendiente de definir

- Stock agotado: qué pasa con los productos sin stock (la respuesta del cliente quedó incompleta).
- Stock bajo: por ahora no se muestra información de stock bajo.
- Ofertas: producto duplicado o descuento sobre el producto base.
- Costo y margen: si se registra el costo para calcular ganancia.
- Unidades de medida (kg, unidades, frascos) y si admiten decimales.
- Formato de comunicación con la ticketera.

## Documentación

- [`context.md`](context.md): requisitos originales del cliente.
- [`CONTEXTO_PROYECTO.md`](CONTEXTO_PROYECTO.md): documento de traspaso completo, con decisiones de diseño, entidades sugeridas y endpoints.

## Despliegue en la PC del cliente

Instalación local en Windows (sin nube): ver [`despliegue/GUIA-INSTALACION.md`](despliegue/GUIA-INSTALACION.md). Requiere **Node.js 24 LTS** y **PostgreSQL 17**; el resto lo hace `despliegue/1_INSTALAR.bat`.
