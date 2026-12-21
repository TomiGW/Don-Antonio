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
| `App.tsx` | `AuthProvider` + `BrowserRouter`. Rutas: `/login`, y dentro de `Layout`: `/` (Panel), `/ventas`, `/productos`; cualquier otra ruta redirige al inicio. Una ruta existe solo si su flag está activa. |
| `features.ts` | `FEATURES = { dashboard, ventas, busquedaGlobal, productos }`. Poner un flag en `false` oculta la pantalla del menú y de las rutas (sirve para publicar de a poco). `HOME_PATH` es la pantalla inicial según lo habilitado. |

## `api/` — hablar con el backend
| Archivo | Descripción |
|---|---|
| `client.ts` | **Cliente HTTP.** `api(método, ruta, cuerpo?)` devuelve el JSON o lanza `ApiError`. Agrega el access token (guardado solo en memoria). Si una request responde 401 intenta **renovar la sesión** una sola vez (aunque fallen varias a la vez) y reintenta; si no puede, avisa a `AuthContext` (`setSessionLostHandler`) para volver al login. `apiBlob` descarga archivos. Sin conexión lanza `ApiError` con `status` 0. |
| `categories.ts` | `listCategories` y `createCategory` (tipo `Categoria`). |
| `products.ts` | Funciones de productos y carga masiva (`listProducts`, `suggestProducts`, `loadProduct`, `editProduct`, `adjustStock`, `deleteProducts`, `dryRunImport`, `commitImport`, `cancelImport`, `downloadTemplate`) y los tipos `Producto`, `ProductoInput`, `DryRunResult`, etc. `clean()` quita los campos vacíos para que el backend responda "falta el dato" y no "valor incorrecto". También el **aviso global** `notifyProductsChanged` / `onProductsChanged`: tras cargar, editar, importar o eliminar, el listado se recarga solo. |
| `labels.ts` | `previewLabel`, `printLabel` y las constantes del rango de peso. |
| `sales.ts` | Ventas: `listSales`, `createSale`, `deleteSale`, `getSalesStats`, `downloadSalesExport`, tipos `Venta`, `Stats`, y el aviso global `notifySalesChanged` / `onSalesChanged`. `products.ts` suma `reduceStock`. |

## `auth/AuthContext.tsx` — sesión
`AuthProvider` guarda el token en memoria. Al cargar la página pide uno nuevo con la cookie de refresh (por eso hay un estado `loading`). Expone `login`, `logout` y `token` a través de `useAuth()`.

## `utils/` y `hooks/`
| Archivo | Descripción |
|---|---|
| `utils/format.ts` | `formatMoney` (`$ 1.234,50`), `formatDateTime` (hora de Buenos Aires) y `normalizeText` (minúsculas sin tildes, igual que el backend). |
| `utils/apiErrors.ts` | `errorMessage(e)` (mensaje para mostrar), `formErrorsFrom(e)` (separa errores por campo y el general) y `withoutKey` (limpia el error de un campo al editarlo). Evitan repetir el manejo de errores en cada formulario. |
| `hooks/useProductSuggestions.ts` | Autocompletado: espera 250 ms entre teclas, descarta respuestas viejas y devuelve `{suggestions, clear}`. Lo usan el formulario de producto y el de etiquetas. |

## `components/`
| Archivo | Descripción |
|---|---|
| `Layout.tsx` | Estructura de las pantallas internas: menú lateral, barra superior (buscador sin función todavía y botón *Salir*) y el botón **+**. Si no hay sesión redirige a `/login`. |
| `AddMenu.tsx` | Botón flotante **+** con las tres acciones; abre el pop up elegido. |
| `Modal.tsx` | Pop up genérico (se cierra con Esc, ×, o clic afuera). |
| `PageHead.tsx` | Título y subtítulo de pantalla. |
| `SuggestionList.tsx` | Lista desplegable de sugerencias (la muestran ambos formularios). |
| `ProductFormModal.tsx` | Formulario de producto (categoría con desplegable y **+ Nueva categoría**, descripción; selector de **tipo** (unitario / pesable); los precios mostrados dependen del tipo y la categoría: pesable de Fiambres por 100/250 gr, otro pesable por kilo, unitario por unidad; hook `useCategories`) con **tres modos**: *carga nueva*; *carga sobre existente* (se elige del autocompletado y suma stock); *edición* (cambia el catálogo y, en pesables, el stock). `saveLoad` y `saveEdit` hacen el guardado; los errores se muestran junto a cada campo. |
| `ImportModal.tsx` | Carga masiva en tres fases: **elegir** archivo (con enlace a la plantilla) → **revisar** el informe (resumen, errores, advertencias; solo se puede continuar sin errores) → **listo**. Cancelar descarta el lote pendiente en el servidor. |
| `LabelModal.tsx` | Etiquetas: se elige el producto por código o nombre; en pesables se pide el peso. El valor y la imagen de vista previa los trae del backend con 250 ms de espera; imprime con *Imprimir etiqueta*. Si el nombre se escribió sin elegir de la lista, intenta resolverlo por coincidencia exacta. |

## `pages/`
| Archivo | Descripción |
|---|---|
| `Login.tsx` | Usuario y contraseña. Con sesión activa redirige al inicio. |
| `Productos.tsx` | Catálogo en tarjetas: búsqueda con espera de 300 ms, paginación de 24, editar, eliminar uno o varios (modo *Seleccionar varios* con confirmación). Se recarga solo cuando otro pop up avisa que los productos cambiaron. Si al eliminar queda vacía la última página, retrocede. |
| `Ventas.tsx` | Historial en filas (id, fecha, productos y cantidades, precio de cada uno, total, forma de pago, pago y vuelto), paginado de a 20. **Nueva venta** abre `SaleFormModal`. **Eliminar** pide reconfirmación (avisa cuántas unidades vuelven al stock). No hay edición. |
| `Dashboard.tsx` | Métricas de los últimos 30 días (total, cantidad de ventas, ticket promedio), gráfico de barras diarias en SVG, ranking de más vendidos por facturación y botón **Exportar historial completo (Excel)**. Se recarga con `onSalesChanged`. |

`Productos.tsx` muestra el botón **Reducir stock** (con confirmación) en los productos pesables: baja 1 pieza entera del stock.
`components/SaleFormModal.tsx`: carrito con autocompletado; unitarios en unidades (tope = stock), fiambres en gramos con el precio calculado por el backend (`previewLabel`); forma de pago y, en efectivo, "Paga con" con el vuelto en vivo.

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
| `npm run test:e2e` | Playwright (chromium, 1280x720). Levanta `npm run dev` solo si no está corriendo. |

- **Componentes (Vitest + Testing Library + jsdom):** archivos `src/**/*.test.tsx`. Prueban componentes y hooks de forma aislada, con la interacción de usuario simulada (`@testing-library/user-event`) y matchers de `jest-dom`. Setup en `src/test/setup.ts`; `src/test/smoke.test.tsx` solo comprueba que el entorno anda.
- **E2E (Playwright):** archivos en `e2e/`. Recorren la interfaz en el navegador con la API mockeada (`page.route`): no requieren backend, credenciales ni datos reales.
- Primera vez en una máquina: `npx playwright install chromium`. Los reportes (`playwright-report/`, `test-results/`) están en `.gitignore`.
