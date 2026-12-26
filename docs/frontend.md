# Frontend (`frontend/src`)

Aplicación web **React 19 + TypeScript + Vite**, en español. Es una SPA con `react-router-dom`. No usa librerías de estado ni de UI: estado local con `useState`, estilos en un único `index.css` con variables de color.

## Cómo corre
- **Desarrollo:** `npm run dev` (puerto 5173). `vite.config.ts` redirige `/api` a `http://localhost:3000`, así la web y la API comparten origen y la cookie de sesión (`SameSite=Strict`) funciona sin CORS.
- **Producción local:** `npm run build` genera `frontend/dist` y el backend lo sirve (`FRONTEND_DIST`).

## Estructura
```
src/
  main.tsx            arranque de React
  App.tsx             rutas
  features.ts         interruptores de pantallas (feature flags)
  index.css           estilos
  api/                comunicación con el backend
  auth/               sesión
  hooks/              lógica reutilizable
  utils/              formatos y manejo de errores
  components/         piezas de interfaz y pop ups
  pages/              pantallas
```

## Arranque y rutas
| Archivo | Descripción |
|---|---|
| `main.tsx` | Monta `<App/>` en `#root` con `StrictMode`. |
| `App.tsx` | `AuthProvider` + `BrowserRouter`. Rutas: `/login`, y dentro de `Layout`: `/` (Panel), `/ventas`, `/productos`, `/calculadora`; cualquier otra ruta redirige al inicio. Una ruta existe solo si su flag está activa. |
| `features.ts` | `FEATURES = { dashboard, ventas, busquedaGlobal, productos, calculadora }`. Poner un flag en `false` oculta la pantalla del menú y de las rutas (sirve para publicar de a poco). `HOME_PATH` es la pantalla inicial según lo habilitado. |

## `api/` — hablar con el backend
| Archivo | Descripción |
|---|---|
| `client.ts` | **Cliente HTTP.** `api(método, ruta, cuerpo?)` devuelve el JSON o lanza `ApiError`. Agrega el access token (guardado solo en memoria). Si una request responde 401 intenta **renovar la sesión** una sola vez (aunque fallen varias a la vez) y reintenta; si no puede, avisa a `AuthContext` (`setSessionLostHandler`) para volver al login. `apiBlob` descarga archivos. Sin conexión lanza `ApiError` con `status` 0. |
| `categories.ts` | `listCategories` y `createCategory` (tipo `Categoria`). |
| `products.ts` | Funciones de productos y carga masiva (`listProducts`, `suggestProducts`, `loadProduct`, `editProduct`, `adjustStock`, `previewPrice`, `deleteProducts`, `dryRunImport`, `commitImport`, `cancelImport`, `downloadTemplate`) y los tipos `Producto`, `ProductoInput`, `DryRunResult`, etc. `clean()` quita los campos vacíos para que el backend responda "falta el dato" y no "valor incorrecto". También el **aviso global** `notifyProductsChanged` / `onProductsChanged`: tras cargar, editar, importar o eliminar, el listado se recarga solo. |
| `labels.ts` | `previewLabel`, `printLabel` y las constantes del rango de peso. |
| `sales.ts` | Ventas: `listSales`, `createSale`, `deleteSale`, `previewReceipt`, `printReceipt`, `getSalesStats`, `downloadSalesExport`, tipos `Venta`, `Stats`, y el aviso global `notifySalesChanged` / `onSalesChanged`. |

## `auth/AuthContext.tsx` — sesión
`AuthProvider` guarda el token en memoria. Al cargar la página pide uno nuevo con la cookie de refresh (por eso hay un estado `loading`). Expone `login`, `logout` y `token` a través de `useAuth()`.

## `utils/` y `hooks/`
| Archivo | Descripción |
|---|---|
| `utils/format.ts` | `formatMoney` (`$ 1.234,50`), `formatDateTime` (hora de Buenos Aires), `normalizeText` (minúsculas sin tildes, igual que el backend) y `parseMoneyText` (importe escrito con coma o punto, o `null`). |
| `utils/apiErrors.ts` | `errorMessage(e)` (mensaje para mostrar), `formErrorsFrom(e)` (separa errores por campo y el general) y `withoutKey` (limpia el error de un campo al editarlo). Evitan repetir el manejo de errores en cada formulario. |
| `hooks/useProductSuggestions.ts` | Autocompletado: espera 250 ms entre teclas, descarta respuestas viejas y devuelve `{suggestions, clear}` más el estado (`searching`, `failed`, `notFound`, `retry`). Lo usan el formulario de producto, el de etiquetas, la venta y la calculadora. |
| `hooks/usePricePreview.ts` | Precio sugerido del servidor (espera 400 ms, descarta respuestas viejas, `retry`). `useCalculo` suma la validación de los datos; `useGananciaAnterior` obtiene lo guardado de un producto para comparar. |
| `utils/calculo.ts` | Validación de costo y datos de pieza, pedido al preview, ganancia de un precio escrito y campos a enviar al guardar. No calcula precios sugeridos. |

## `components/`
| Archivo | Descripción |
|---|---|
| `Layout.tsx` | Estructura de las pantallas internas: menú lateral, barra superior (buscador sin función todavía y botón *Salir*) y el botón **+**. Si no hay sesión redirige a `/login`. |
| `AddMenu.tsx` | Botón flotante **+** con las tres acciones; abre el pop up elegido. |
| `Modal.tsx` | Pop up genérico (se cierra con Esc, ×, o clic afuera). Al abrir deja el foco adentro (en el contenedor si el contenido no lo pide), Tab / Shift+Tab ciclan dentro y al cerrar lo devuelve a quien lo abrió. Si hay varios, el teclado lo atiende solo el de arriba; `bloqueado` impide cerrar (deshabilita la × e ignora Escape y clic afuera). |
| `PageHead.tsx` | Título y subtítulo de pantalla. |
| `SuggestionList.tsx` | Lista desplegable de sugerencias (la usan los formularios de producto, venta y etiquetas). Con `keysRef` (solo la carga de producto) sus botones son `option` y se maneja con teclado: ↑/↓ resaltan, Enter elige la resaltada y Tab no recorre las sugerencias; en ese campo, Enter sin resaltado pasa a *Marca* sin enviar el formulario. |
| `ThemeToggle.tsx` | Interruptor de **modo noche** (barra superior y login). Arranca en claro, sin seguir al sistema; guarda la elección en `localStorage` (`don-antonio:tema`). `public/tema.js` la aplica antes del primer pintado (archivo externo por la CSP). Los colores de ambos temas son las variables de `index.css`. |
| `ProductFormModal.tsx` | Formulario de producto (categoría con desplegable y **+ Nueva categoría**, descripción; selector de **tipo** (unitario / pesable); los precios mostrados dependen del tipo y la categoría: pesable de Fiambres por 100 gr (común y «desde 250 gr»), otro pesable por kilo, unitario por unidad; hook `useCategories`; si en Fiambres el precio desde 250 gr es mayor que el común muestra un aviso que no bloquea el guardado) con **tres modos**: *carga nueva*; *carga sobre existente* (se elige del autocompletado y suma stock); *edición* (cambia el catálogo y, si se desbloquea con el candado, el stock; al desbloquear consulta el stock actual). `saveLoad` y `saveEdit` hacen el guardado; los errores se muestran junto a cada campo (enlazados con `aria-describedby`) y tras un envío el foco va al primero. En carga el foco arranca en *Nombre* (combobox de sugerencias) y vuelve ahí tras guardar o al pulsar *Cargar como nuevo*; tras crear o cancelar una categoría, a *Categoría*. Los avisos y el éxito usan regiones `status` presentes desde antes. Con cambios sin guardar, cerrar (Escape, ×, clic afuera o el botón) pide confirmación; mientras guarda no se puede cerrar. Los datos obligatorios que faltan tienen mensajes propios del formulario. |
| `CamposCalculo.tsx`, `PrecioSugerido.tsx`, `Ganancia.tsx` | Calculadora, compartidos por el formulario y el panel: campos de costo, peso, merma y %; precio sugerido con *Usar el calculado*; ganancia o pérdida de cada precio. Ningún aviso bloquea ni cambia un precio (el formulario sí vacía los precios al cambiar el tipo). El formulario tiene además la prop `inicial` (alta precargada desde la calculadora, cuenta como cambios sin guardar). |
| `ImportModal.tsx` | Carga masiva en tres fases: **elegir** archivo (con enlace a la plantilla) → **revisar** el informe (resumen, errores, advertencias; solo se puede continuar sin errores) → **listo**. Cancelar descarta el lote pendiente en el servidor. |
| `LabelModal.tsx` | Etiquetas: se elige el producto por código o nombre; en pesables se pide el peso. El valor y la imagen de vista previa los trae del backend con 250 ms de espera; imprime con *Imprimir etiqueta*. Si el nombre se escribió sin elegir de la lista, intenta resolverlo por coincidencia exacta. |
| `FacturaModal.tsx` | Comprobante interno de venta (estilos en `factura.css`): vista previa del backend, aviso de colocar el rollo de factura e impresión. Se abre como *Venta registrada* tras el alta o como *Factura V-000123* al reimprimir desde el historial. Mientras imprime no se puede cerrar; si la vista previa falla igual deja imprimir. |

## `pages/`
| Archivo | Descripción |
|---|---|
| `Login.tsx` | Usuario y contraseña. Con sesión activa redirige al inicio. |
| `Productos.tsx` | Catálogo en tarjetas: búsqueda con espera de 300 ms, paginación de 24, editar, eliminar uno o varios (modo *Seleccionar varios* con confirmación). Se recarga solo cuando otro pop up avisa que los productos cambiaron. Si al eliminar queda vacía la última página, retrocede. |
| `Ventas.tsx` | Historial en filas (id, fecha, productos y cantidades, precio de cada uno, total, forma de pago, pago y vuelto), paginado de a 20. **Nueva venta** abre `SaleFormModal` y, al registrar, `FacturaModal`. El ícono de impresora de cada fila reimprime el comprobante. **Eliminar** (ícono de tacho) pide reconfirmación y, si hay productos por unidad, deja elegir si vuelven al stock. No hay edición. |
| `Calculadora.tsx` | *Producto cargado* (buscador; *Usar el calculado* pide confirmación con una tabla Hoy/Nuevo y guarda con `PATCH` solo lo que cambia, sin tocar el stock) o *Producto suelto* (abre el alta precargada). En el celular muestra una barra fija con el sugerido. |
| `Dashboard.tsx` | Métricas de los últimos 30 días (total, cantidad de ventas, ticket promedio), gráfico de barras diarias en SVG, ranking de más vendidos por facturación y botón **Exportar historial completo (Excel)**. Se recarga con `onSalesChanged`. |

`components/SaleFormModal.tsx`: carrito con autocompletado; unitarios en unidades (tope = stock), fiambres en gramos con el precio calculado por el backend (`previewLabel`); forma de pago y, en efectivo, "Paga con" con el vuelto en vivo. Si no puede obtener el precio de un peso lo dice en la línea (con *Reintentar* ante un error) y no deja registrar. Mientras guarda no se puede cerrar.

## Cómo agregar una pantalla
1. Crear `pages/NuevaPantalla.tsx` (usar `PageHead`).
2. Agregar su flag en `features.ts`, su `<Route>` en `App.tsx` y su entrada en `links` de `Layout.tsx`.
3. Si necesita datos, crear las funciones en `api/` y reutilizar `api()` de `client.ts`.

## Tests
Los comandos se corren desde `frontend/`.

| Comando | Qué hace |
|---|---|
| `npm test` | Vitest una vez (`vitest run`). |
| `npm run test:watch` | Vitest en modo watch. |
| `npm run test:e2e` | Playwright proyecto `mock` (chromium, 1280x720), API mockeada. Levanta `npm run dev` solo si no está corriendo. |
| `npm run test:e2e:real` | Playwright proyecto `real`: contra el backend real de desarrollo (ver abajo). Se saltea con un aviso si faltan `E2E_USER` / `E2E_PASSWORD`. |

- **Componentes (Vitest + Testing Library + jsdom):** archivos `src/**/*.test.tsx`. Prueban componentes y hooks de forma aislada, con la interacción de usuario simulada (`@testing-library/user-event`) y matchers de `jest-dom`. Setup en `src/test/setup.ts`; `src/test/smoke.test.tsx` solo comprueba que el entorno anda.
- **E2E mockeados (Playwright, `e2e/*.spec.ts`):** recorren la interfaz en el navegador con la API mockeada (`page.route`): no requieren backend, credenciales ni datos reales.
- **E2E contra el backend real (`e2e/real/*.spec.ts`, `npm run test:e2e:real`):** recorren login, alta manual de producto (sugerencias reales), listado/búsqueda, edición, venta, eliminación de la venta y del producto.
  - Requisitos: backend de desarrollo corriendo en `http://localhost:3000` con su base local (Postgres de `backend/docker-compose.yml`, `127.0.0.1:55432`); Vite lo proxea. Nunca apuntar a una base con datos reales.
  - Credenciales: variables de entorno `E2E_USER` y `E2E_PASSWORD` (el mismo usuario admin de dev). Se leen solo de `process.env`; no se guardan ni se imprimen. Si faltan, los tests se saltean con ese motivo.
  - Datos que crea: productos y una venta cuyo nombre empieza con `E2E-<timestamp>` (dos productos "Alfa"/"Beta" por API para tener sugerencias, y uno "Gamma" desde la UI). Limpieza: el propio flujo borra la venta y el producto por la UI, y un `afterAll` borra por API (también si un test falla) solo las ventas con esos productos y los productos con ese prefijo. El borrado es lógico (como el de la app).
  - Límite de login del backend: 5 intentos por minuto por IP; los tests hacen 3, evitá correrlos en bucle.
- Primera vez en una máquina: `npx playwright install chromium`. Los reportes (`playwright-report/`, `test-results/`) están en `.gitignore`.
