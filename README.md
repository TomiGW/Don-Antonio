# Don Antonio

Sistema de administración de **Don Antonio**, un local familiar de fiambres y almacén en Marítimo (Argentina). Hoy sirve para **cargar y mantener el catálogo de productos con su stock** e **imprimir etiquetas de precio**. Es de uso interno (dueño y personal), no una tienda pública.

- **Idioma:** español (Argentina) · **Moneda:** pesos (`$ 4.862.300,50`) · **Zona horaria:** `America/Argentina/Buenos_Aires`
- **Estado:** primera versión estable, pensada para correr **en una PC del local con Windows** (sin nube). Ver [Instalación](#instalación-en-la-pc-del-cliente).

---

## Qué puede hacer hoy

### 1. Ingresar al sistema
Hay **un único usuario administrador** (`admin`). Se entra con usuario y contraseña; la sesión se renueva sola y dura hasta 7 días. Si la sesión vence, el sistema vuelve a pedir la clave.

### 2. Ver y buscar productos (pantalla *Productos*)
Muestra el catálogo en tarjetas con nombre, marca, código, descripción, precio, stock, categoría y fecha del último ingreso. Se puede **buscar por nombre o código** (sin importar tildes ni mayúsculas) y se navega por páginas de 24.

Cada producto tiene una **categoría** (*Fiambres, Lacteos, Pastas, Conservar, Bebidas, Veganos*; se pueden agregar más) y un **tipo** (*unitario* o *pesable*). El tipo se elige aparte y se combina con cualquier categoría (Panificados pesables o unitarios, Fiambres pesables o unitarios…). El precio depende de ambos:
- **Unitario (cualquier categoría):** un solo precio, **por unidad**.
- **Pesable que no es de Fiambres:** un solo precio, **por kilo**. Al vender o etiquetar se indica el peso y el total es proporcional.
- **Pesable de Fiambres:** dos precios, **ambos por cada 100 g**: el común (para pedidos de menos de 250 g) y el de descuento (para 250 g o más). En los dos casos el total es `peso × precio / 100`.
- Las **ofertas** se marcan con una etiqueta y pueden repetir nombre y marca de otro producto.

### 3. Añadir un producto o sumar stock (botón **+** → *Añadir un nuevo producto*)
Se completa un formulario (nombre, marca, distribuidor, categoría, tipo, descripción opcional, precios, costo y cantidad ingresada). Según el tipo y la categoría el formulario muestra el precio que corresponde (en un fiambre pesable, dos precios por cada 100 g: el común y el de descuento llevando 250 g o más; por kilo en otro pesable; por unidad en un unitario). Si falta una categoría se puede crear ahí mismo con **+ Nueva categoría**.
- Al escribir el nombre aparecen **sugerencias**: si se elige un producto que ya existe, la carga **actualiza sus datos y le suma la cantidad al stock**.
- Si no se elige ninguno, se **crea un producto nuevo** y el sistema le asigna un código automático (`P-000123`).
- No se pueden repetir nombre + marca (salvo ofertas). Cada campo mal cargado se marca con su mensaje.

### 4. Cargar muchos productos con Excel (botón **+** → *Cargar varios productos*)
1. Se descarga la **plantilla** de Excel y se completa una fila por producto. La columna `categoria` es un **desplegable** con las categorías del sistema (si se agrega una categoría nueva, aparece al descargar la plantilla de nuevo); `descripcion` es opcional.
2. Se sube el archivo: el sistema **lo revisa sin guardar nada** y muestra un resumen (filas, nuevos, existentes, unidades) con **errores** (no dejan continuar) y **advertencias** (se puede continuar).
3. Si todo está bien se presiona *Continuar* y recién ahí se guarda, todo junto o nada. Se informa cuántos productos se crearon, cuántos se actualizaron y cuántas unidades se sumaron.

Se acepta solo `.xlsx` (hasta 2 MB y 5.000 filas). Detalle de reglas: [`docs/carga-productos.md`](docs/carga-productos.md).

### 5. Editar y eliminar productos
- **Editar** (desde la tarjeta): cambia nombre, marca, categoría, tipo, descripción, precios, costo y oferta. En los **pesables** también se puede corregir el **stock** a mano.
- **Eliminar**: uno desde su tarjeta, o varios con *Seleccionar varios*. Pide confirmación. El borrado es **lógico**: el producto deja de verse pero su historial se conserva.

### 6. Imprimir etiquetas de precio (botón **+** → *Generar una nueva etiqueta*)
Se elige el producto (por código o nombre). Si es **pesable** se escribe el peso en gramos (100 g a 50 kg) y el sistema **calcula el precio** y el precio por kg. Muestra una **vista previa** de la etiqueta y la **imprime** en la impresora térmica **SCH-370B** (etiqueta de 54 × 43 mm). Detalle: [`docs/etiquetas.md`](docs/etiquetas.md).

### 7. Cosas que pasan por detrás
- **Registro de auditoría:** cada alta, edición, borrado, ajuste de stock, carga masiva e impresión queda anotado (quién, qué y cuándo) en la base de datos.
- **Seguridad:** contraseña guardada con hash argon2id, tokens JWT, límite de intentos de login, validación estricta de todo lo que entra, protección contra archivos Excel maliciosos.
- **Libro de stock:** el stock de cada producto es la suma de movimientos inmutables (ingresos y ajustes), así siempre se puede explicar de dónde sale cada número.

### 8. Registrar ventas (pantalla *Ventas*)
- **Nueva venta:** se arma el carrito (producto por nombre o código), se elige la forma de pago (efectivo, transferencia o débito) y, en efectivo, con cuánto paga el cliente (se calcula el vuelto). Los productos **por unidad** descuentan stock (no deja vender más de lo disponible); los **fiambres** se cargan por peso en gramos, con el mismo precio que las etiquetas, y **no** descuentan stock.
- **Historial:** una fila por venta con id (`V-000123`), fecha, productos y cantidades, precio de cada uno, precio final, forma de pago, pago y devolución. Las ventas **no se editan**. Eliminar una venta pide reconfirmación y, si tiene productos por unidad, permite elegir si esas unidades vuelven al stock.

### 9. Panel principal
Ventas de los **últimos 30 días** (total, cantidad, ticket promedio, gráfico por día), **productos más vendidos** (por facturación) y botón para **exportar todo el historial de ventas a Excel**.

### Todavía no disponible
| Pantalla / función | Estado |
|---|---|
| **Ingresos de stock** (historial) | Los ingresos se guardan, pero aún no hay pantalla para verlos |
| **Buscador de la barra superior** | Está el campo, pero no hace nada todavía |
| Categorías, fotos de producto, productos destacados | No implementado |

Las pantallas incompletas se pueden ocultar con las *feature flags* de [`frontend/src/features.ts`](frontend/src/features.ts).

---

## Cómo está armado

```
┌──────────────┐   /api/v1 (JSON)    ┌────────────────────┐        ┌────────────┐
│  Frontend    │ ──────────────────▶ │  Backend (API)     │ ─────▶ │ PostgreSQL │
│  React + Vite│ ◀────────────────── │  Node + Fastify    │        └────────────┘
└──────────────┘                     │                    │ ─────▶ Impresora SCH-370B
                                     └────────────────────┘        (spooler de Windows)
```

Es un **monolito**: en producción local la propia API también entrega la web, así que todo corre en un solo proceso.

| Carpeta | Contenido |
|---|---|
| [`backend/`](backend) | API (Node 24, Fastify, TypeScript, PostgreSQL). Código en `backend/src`, pruebas en `backend/test`. |
| [`frontend/`](frontend) | Aplicación web (React 19, TypeScript, Vite). |
| [`despliegue/`](despliegue) | Instalador y scripts para la PC del cliente (Windows). |
| [`docs/`](docs) | Documentación (ver índice abajo). |

## Documentación

Empezá por [`docs/README.md`](docs/README.md), que tiene el índice completo. Lo principal:

| Documento | Para qué sirve |
|---|---|
| [`docs/modelo-de-datos.md`](docs/modelo-de-datos.md) | Todos los objetos, atributos y reglas de datos (tablas, campos de la API, estados). |
| [`docs/api.md`](docs/api.md) | Referencia de cada endpoint y de los códigos de error. |
| [`docs/backend/`](docs/backend) | Explicación archivo por archivo del backend. |
| [`docs/frontend.md`](docs/frontend.md) | Explicación archivo por archivo del frontend. |
| [`docs/carga-productos.md`](docs/carga-productos.md) · [`docs/etiquetas.md`](docs/etiquetas.md) | Requisitos y reglas de carga de productos y de etiquetas. |
| [`despliegue/GUIA-INSTALACION.md`](despliegue/GUIA-INSTALACION.md) | Instalación en la PC del cliente. |

## Levantar el proyecto en desarrollo

Desde la raíz del proyecto:

```powershell
npm run dev
```

Hace, en orden: verifica que Docker esté activo y que exista `backend/.env` (con `DATABASE_URL`), levanta la base de datos, instala dependencias si falta `node_modules`, aplica las migraciones y arranca la API (`[api]`, http://localhost:3000) y la web (`[web]`, **http://localhost:5173**) en paralelo. No abre el navegador. `Ctrl+C` apaga API y web; la base de datos sigue corriendo.

Si algo falla, avisa en español y sale con error:
- **Docker apagado:** abrí Docker Desktop, esperá a que inicie y reintentá.
- **Puerto 3000 o 5173 ocupado:** cerrá lo que lo usa (por ejemplo otro `npm run dev`) y reintentá.
- **Falta `backend/.env` o `DATABASE_URL`:** copiá `backend/.env.example` a `backend/.env` y completalo (ver [Desarrollo](#desarrollo)). El script nunca lo crea ni lo modifica.

Otros comandos de la raíz: `npm run db:up` / `npm run db:down` (levantar/apagar la base de datos), `npm test` (pruebas del backend) y `npm run build` (compila la web).

## Desarrollo

Requisitos: **Node.js 24**, **Docker** (solo para la base de datos de desarrollo).

```powershell
# 1) Base de datos (PostgreSQL 17 en localhost:55432)
cd backend
npm install
docker compose up -d db

# 2) Configuración: copiar .env.example a .env y completar JWT_SECRET y ADMIN_PASSWORD_HASH
copy .env.example .env
npx tsx src/auth/hash-cli.ts "una-clave-de-12-o-mas-caracteres"   # imprime el hash para ADMIN_PASSWORD_HASH

# 3) API en http://localhost:3000 (aplica las migraciones al iniciar)
npm run dev

# 4) Web en http://localhost:5173 (en otra terminal; redirige /api a la API)
cd ../frontend
npm install
npm run dev
```

| Comando | Dónde | Qué hace |
|---|---|---|
| `npm test` | `backend` | Pruebas unitarias, de integración y de seguridad (sin Docker usa PGlite, Postgres en memoria). |
| `npm run test:perf` | `backend` | Pruebas de rendimiento (escribe `perf-report.md`). |
| `npm run typecheck` | `backend` | Chequeo de tipos. |
| `npm run build` | `frontend` | Compila la web a `frontend/dist`. |
| `npm run lint` | `frontend` | Revisión de código con oxlint. |

## Instalación en la PC del cliente

Resumen: el cliente instala **Node.js 24 LTS** y **PostgreSQL 17**, descomprime `DonAntonio.zip` en `C:\DonAntonio` y hace doble clic en `despliegue\1_INSTALAR.bat`. Después usa el ícono **Don Antonio** del Escritorio. Guía completa, copias de seguridad y solución de problemas: [`despliegue/GUIA-INSTALACION.md`](despliegue/GUIA-INSTALACION.md).

## Decisiones de diseño vigentes

- **Un solo administrador**, configurado por variables de entorno (no hay tabla de usuarios todavía).
- **Dinero** en `NUMERIC(12,2)` en la base y en **centavos enteros** al calcular etiquetas; nunca decimales binarios.
- **Borrado lógico** (`deleted_at`) para no romper el historial.
- **Código de producto** autogenerado (`P-000123`) salvo que se cargue uno propio desde Excel.
- Diseño visual: fondo crema `#F7F1E3`, verde bosque `#23483A`, mostaza `#E3A82B`, ciruela `#7B2D4E`; títulos en Fraunces y texto en DM Sans. Mock en [Figma](https://www.figma.com/design/ZJ59ZvfQZBD7DYpyekeZiH).
- Pendientes de definir con el cliente: stock agotado/bajo, forma de las ofertas, unidades de medida, formato de comunicación con la ticketera. Ver [`docs/CONTEXTO_PROYECTO.md`](docs/CONTEXTO_PROYECTO.md).
