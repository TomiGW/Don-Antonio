# Futuras correcciones (tickets de UI/UX)

Hallazgos de la auditoría de la interfaz que **no se hacen ahora**. Cada ticket se puede tomar de forma independiente.

## Cómo usar este archivo
- Buscá el ticket en la tabla índice y andá a su sección.
- Los tickets **Corrección menor** son CSS o markup que no cambian flujos: se pueden pasar directo a implementación.
- Los tickets **Requiere decisión** tienen opciones y una pregunta pendiente. No se implementan hasta tener la respuesta del usuario.
- Los números de línea son aproximados (auditoría hecha sobre el código estático, sin ver el sistema en un navegador). Confirmar al tomar el ticket.
- Al terminar un ticket, marcarlo como hecho en la tabla (agregar "HECHO" al título) y correr tests, lint y build.
- Ya resueltos o en curso (no están acá): lista de sugerencias de nombre (SuggestionList), estado de error mostrado junto al "vacío" (C1), feedback de guardado fuera de pantalla en modales largos (C2) y desborde de textos en tarjetas de producto (C5).

## Tabla índice

| ID | Título | Prioridad | Tipo |
|----|--------|-----------|------|
| FC-01 | Vista previa de etiqueta desborda en celulares | media | Corrección menor |
| FC-02 | Botones de la tarjeta de producto se rompen en pantallas angostas | media | Corrección menor |
| FC-03 | Botón "+" tapa contenido al final (móvil) | media | Corrección menor |
| FC-04 | Altura del modal con `vh` en navegadores móviles | baja | Corrección menor |
| FC-05 | Botón × y botones de ícono muy chicos para tocar HECHO | baja | Corrección menor |
| FC-06 | Tabla de ventas aplastada en pantallas angostas | media | Corrección menor |
| FC-07 | Gráfico del panel ilegible en pantallas angostas | baja | Corrección menor |
| FC-08 | Carrito de la venta se reacomoda mal en ≤640 px | baja | Corrección menor |
| FC-09 | Barra inferior móvil sin zona segura de iOS | baja | Corrección menor |
| FC-10 | Barra superior y botón "Salir" en móvil | baja | Corrección menor |
| FC-11 | Botón "+" tapa contenido al final (escritorio) | media | Corrección menor |
| FC-12 | Menú "+" no se cierra con Escape ni clic afuera | media | Corrección menor |
| FC-13 | Modal sin foco inicial ni trampa de foco HECHO | media | Corrección menor |
| FC-14 | Modal no bloquea el scroll del fondo | baja | Corrección menor |
| FC-15 | Botones y enlaces sin hover, active ni foco visible | media | Corrección menor |
| FC-16 | "Registrar venta" deshabilitado sin explicación | media | Corrección menor |
| FC-17 | Campos de solo lectura parecen editables | baja | Corrección menor |
| FC-18 | Errores de página sin caja y avisos que no se limpian | media | Corrección menor |
| FC-19 | Sin indicación de carga al buscar/paginar ni scroll arriba | media | Corrección menor |
| FC-20 | Login y arranque: estados de carga y errores | media | Corrección menor |
| FC-21 | Contraste del texto apagado y colores sueltos | baja | Corrección menor |
| FC-22 | Negrita falsa en Fraunces | baja | Corrección menor |
| FC-23 | Inconsistencias de estilo de inputs y buscador sin label | baja | Corrección menor |
| FC-24 | Jerarquía de títulos y título de pestaña por ruta | baja | Corrección menor |
| FC-25 | Errores de campo sin `aria-describedby` / avisos sin `role` (PARCIAL) | baja | Corrección menor |
| FC-26 | El botón "+" sin texto visible | baja | Corrección menor |
| FC-27 | Bloquear el cierre del modal mientras se guarda (PARCIAL) | media | Requiere decisión |
| FC-28 | Confirmar al cerrar un modal con datos sin guardar (PARCIAL) | media | Requiere decisión |
| FC-29 | Texto de ayuda del "Precio del costo" HECHO | baja | Requiere decisión |
| FC-30 | Ventas como tarjetas en móvil | baja | Requiere decisión |
| FC-31 | Detalle del gráfico al tocar una barra | baja | Requiere decisión |
| FC-32 | Enter con lector de código de barras en "Nueva venta" | alta | Requiere decisión |
| FC-33 | Mostrar nombres en lugar de códigos en confirmaciones y títulos | baja | Requiere decisión |
| FC-34 | Ampliar cobertura de tests de frontend | media | Corrección menor |
| FC-35 | Unificar el pie de los modales en un componente `ModalPie` | baja | Corrección menor |
| FC-36 | Pie fijo (`modal-pie`) también en ImportModal | baja | Corrección menor |
| FC-37 | Tab en el campo nombre entra a cada sugerencia (hasta 10 paradas de Tab) HECHO | baja | Requiere decisión de UX |
| FC-38 | Venta abierta: se cobra el precio nuevo aunque la pantalla muestre el viejo | media | Esperando indicación del usuario |

---

## Pendientes por móvil / pantallas angostas (FC-01 a FC-10)

> Nota: el sistema es de escritorio, se pospone responsive móvil por decisión del usuario.

### FC-01 Vista previa de etiqueta desborda en celulares
- Prioridad: media. Tipo: Corrección menor.
- Archivos: `frontend/src/components/LabelModal.tsx:183-185` (`width={324} height={258}`), `frontend/src/index.css:217`.
- Reproducir: abrir "Generar una nueva etiqueta" en un ancho de 320-360 px y elegir un producto: la imagen se sale del modal y aparece scroll horizontal.
- Corrección: `.etiqueta-preview img { max-width: 100%; height: auto; }`.
- Hecho cuando: en 320 px la imagen cabe dentro del modal sin scroll horizontal.

### FC-02 Botones de la tarjeta de producto se rompen en pantallas angostas
- Prioridad: media. Tipo: Corrección menor.
- Archivos: `frontend/src/index.css:204` (`.producto footer`), `frontend/src/pages/Productos.tsx:178-186`.
- Reproducir: en un producto pesable (3 botones) con tarjeta de ~260 px, los botones quedan aplastados con texto en varias líneas.
- Corrección: `.producto footer { flex-wrap: wrap }` y `.producto footer .btn { flex: 1 1 auto }`.
- Hecho cuando: los 3 botones se ven completos y legibles en tarjetas de 260 px.

### FC-03 Botón "+" tapa contenido al final (móvil)
- Prioridad: media. Tipo: Corrección menor.
- Archivos: `frontend/src/index.css:116` (`.main` móvil, padding-bottom 88) y `:210` (FAB bottom 84).
- Reproducir: en móvil, ir al final de Productos o Ventas: el "+" queda sobre el último botón de la derecha.
- Corrección: `padding-bottom` de ~160 px en `.main` dentro del media query.
- Hecho cuando: el último elemento de la página se puede tocar sin que lo tape el "+".

### FC-04 Altura del modal con `vh` en navegadores móviles
- Prioridad: baja. Tipo: Corrección menor.
- Archivos: `frontend/src/index.css:144` (`max-height: calc(100vh - 32px)`).
- Reproducir: abrir cualquier modal largo en Chrome/Safari móvil: la barra del navegador recorta el modal y los botones de abajo no se alcanzan.
- Corrección: usar `100dvh` (dejar `vh` como respaldo anterior).
- Hecho cuando: los botones de acción del modal se alcanzan en móvil.

### FC-05 Botón × y botones de ícono muy chicos para tocar
- Estado: HECHO: `.icon-btn` mide al menos 44x44 px (modales y carrito de la venta).
- Prioridad: baja. Tipo: Corrección menor.
- Archivos: `frontend/src/index.css:147` (`.icon-btn`), usado en `Modal.tsx:19` y `SaleFormModal.tsx:146`.
- Reproducir: en una pantalla táctil, el × mide ~20x28 px y cuesta acertarle.
- Corrección: `min-width` y `min-height` de 44 px (o padding equivalente).
- Hecho cuando: el área táctil es de al menos 44x44 px sin cambiar el aspecto del ícono.

### FC-06 Tabla de ventas aplastada en pantallas angostas
- Prioridad: media. Tipo: Corrección menor (mínimo). La versión en tarjetas es FC-30.
- Archivos: `frontend/src/index.css:221-226`, `frontend/src/pages/Ventas.tsx:82-115`.
- Reproducir: ver Ventas en 375 px: 8 columnas apretadas y el botón "Eliminar" lejos, al final.
- Corrección: `.tabla-ventas { min-width: 760px }` dentro del `.tabla-wrap` (que ya tiene scroll horizontal) y una pista visual de scroll. Agregar `aria-label="Eliminar venta {id}"` al botón y un encabezado accesible para la última columna (`<th><span class="sr-only">Acciones</span></th>`).
- Hecho cuando: la tabla se desplaza horizontalmente sin deformarse y los botones tienen nombre accesible.

### FC-07 Gráfico del panel ilegible en pantallas angostas
- Prioridad: baja. Tipo: Corrección menor.
- Archivos: `frontend/src/pages/Dashboard.tsx:16` y `:24`, `frontend/src/index.css:241-244`.
- Reproducir: abrir el Panel principal en 320-375 px: el texto del eje (11 px sobre un `viewBox` de 720) queda de ~5 px.
- Corrección: subir el tamaño del texto del eje y mostrar etiquetas cada 7 días en pantallas angostas (o `viewBox` más angosto).
- Hecho cuando: las etiquetas del eje se leen en 360 px.

### FC-08 Carrito de la venta se reacomoda mal en ≤640 px
- Prioridad: baja. Tipo: Corrección menor.
- Archivos: `frontend/src/index.css:229` y `:249`, `frontend/src/components/SaleFormModal.tsx:131-147`.
- Reproducir: en ≤640 px el carrito pasa a `1fr 90px` con 4 elementos y el subtotal y la × caen en una segunda fila sin orden claro.
- Corrección: definir `grid-template-areas` para móvil (nombre y × arriba; cantidad y subtotal abajo).
- Hecho cuando: cada línea muestra nombre, cantidad, subtotal y × ordenados en 360 px.

### FC-09 Barra inferior móvil sin zona segura de iOS
- Prioridad: baja. Tipo: Corrección menor.
- Archivos: `frontend/src/index.css:103-118`.
- Reproducir: en un iPhone con barra de gestos, la barra de navegación inferior queda pegada al borde.
- Corrección: `padding-bottom: calc(6px + env(safe-area-inset-bottom))` y `viewport-fit=cover` en `index.html` si hace falta.
- Hecho cuando: la barra no queda tapada por la barra de gestos.

### FC-10 Barra superior y botón "Salir" en móvil
- Prioridad: baja. Tipo: Corrección menor.
- Archivos: `frontend/src/components/Layout.tsx:36-43`.
- Reproducir: la barra superior ocupa una franja casi vacía con solo "Salir" (la búsqueda global está desactivada).
- Corrección: en móvil, llevar "Salir" a una posición menos costosa (por ejemplo, en la barra inferior o integrado en el encabezado) y quitar la franja vacía.
- Hecho cuando: no hay franja vacía y "Salir" sigue accesible.

---

## Menores de escritorio pendientes (FC-11 a FC-26, FC-34)

### FC-11 Botón "+" tapa contenido al final (escritorio)
- Prioridad: media. Tipo: Corrección menor.
- Archivos: `frontend/src/index.css:59` (`.main` padding-bottom 32) y `:121` (`.fab-wrap`).
- Reproducir: ir al final de Productos (con paginación) o Ventas: el "+" queda sobre "Siguiente" o sobre el último botón de la derecha.
- Corrección: `.main { padding-bottom: 112px }`.
- Hecho cuando: el último elemento de cada página queda por encima del "+" al llegar al final.

### FC-12 Menú "+" no se cierra con Escape ni clic afuera
- Prioridad: media. Tipo: Corrección menor.
- Archivos: `frontend/src/components/AddMenu.tsx:22-36`.
- Reproducir: abrir el "+" y apretar Escape o hacer clic en otra parte: el menú sigue abierto. Además tiene `role="menu"` sin navegación por flechas.
- Corrección: cerrar con Escape y clic afuera, mover el foco al primer ítem al abrir y devolverlo al botón al cerrar. Alternativa: quitar `role="menu"`/`menuitem`.
- Hecho cuando: Escape y clic afuera cierran el menú y el foco vuelve al botón "+".

### FC-13 Modal sin foco inicial ni trampa de foco
- Estado: HECHO: `Modal.tsx` deja el foco adentro al abrir, lo retiene con Tab / Shift+Tab y lo devuelve a quien abrió.
- Prioridad: media. Tipo: Corrección menor.
- Archivos: `frontend/src/components/Modal.tsx:9-19`.
- Reproducir: abrir un modal y apretar Tab varias veces: el foco sale hacia la página de fondo. Al cerrar no vuelve al botón que lo abrió.
- Corrección: foco inicial en el primer campo (o en el diálogo con `tabIndex=-1`), trampa de foco simple y devolver el foco al cerrar.
- Hecho cuando: Tab nunca sale del modal abierto y al cerrar el foco vuelve a su origen.

### FC-14 Modal no bloquea el scroll del fondo
- Prioridad: baja. Tipo: Corrección menor.
- Archivos: `frontend/src/index.css:140-144`.
- Reproducir: con un modal abierto, usar la rueda del mouse al llegar al final del modal: se mueve la página de atrás.
- Corrección: `overscroll-behavior: contain` en `.modal-fondo` y/o `overflow: hidden` en el body mientras hay un modal abierto.
- Hecho cuando: el fondo no se mueve con el modal abierto.

### FC-15 Botones y enlaces sin hover, active ni foco visible
- Prioridad: media. Tipo: Corrección menor.
- Archivos: `frontend/src/index.css:70-80`, `:127` (solo `.fab` y `.btn` tienen foco).
- Reproducir: pasar el mouse sobre cualquier botón o navegar con Tab por el menú lateral, `.icon-btn`, `.link`, `.segmentos button`, `.fab-menu button`, `.sugerencias button`: no hay cambio visible o el foco es poco claro.
- Corrección: `:hover` y `:active` para `.btn`, `.nav a` y similares, y un `:focus-visible` global (`outline: 3px solid var(--acento); outline-offset: 2px`; sobre fondo oscuro, usar color claro).
- Hecho cuando: todo control interactivo muestra hover y foco visibles con teclado.

### FC-16 "Registrar venta" deshabilitado sin explicación
- Prioridad: media. Tipo: Corrección menor.
- Archivos: `frontend/src/components/SaleFormModal.tsx:186` (y mensaje de pago insuficiente ~179).
- Reproducir: abrir "Nueva venta" y agregar un producto pesable sin peso: el botón queda gris sin decir por qué.
- Corrección: texto de ayuda junto al botón según el motivo ("Agregá un producto", "Ingresá el peso de X", "Ingresá con cuánto paga"). Agregar `role="alert"` al aviso "El pago es menor al total".
- Hecho cuando: siempre que el botón está deshabilitado hay un motivo visible.

### FC-17 Campos de solo lectura parecen editables
- Prioridad: baja. Tipo: Corrección menor.
- Archivos: `frontend/src/components/LabelModal.tsx:152, 170, 174`, `frontend/src/index.css:151-153`.
- Reproducir: elegir un producto en "Generar una nueva etiqueta": "Precio", "Valor de venta" y "Precio por kg" se ven como campos para escribir.
- Corrección: `.campo input[readonly] { background: var(--crema); color: var(--apagado); cursor: default; }`.
- Hecho cuando: los campos calculados se distinguen de los editables.

### FC-18 Errores de página sin caja y avisos que no se limpian
- Prioridad: media. Tipo: Corrección menor.
- Archivos: `frontend/src/index.css:101, 161-162`, `frontend/src/pages/Productos.tsx:144-145`, `frontend/src/pages/Ventas.tsx:74-75`.
- Reproducir: eliminar un producto (aviso verde) y luego provocar un error: ambos mensajes pueden convivir. El error es solo texto ciruela de 14 px, poco visible. El aviso de Productos nunca se limpia.
- Corrección: estilo de caja para errores de página (fondo `--ciruela-suave`, borde ciruela) y limpiar `aviso` y `error` al iniciar otra acción.
- Hecho cuando: los errores se distinguen claramente y no se acumulan mensajes viejos.

### FC-19 Sin indicación de carga al buscar/paginar ni scroll arriba
- Prioridad: media. Tipo: Corrección menor.
- Archivos: `frontend/src/pages/Productos.tsx:28, 147, 194-196` (y análogo en Ventas.tsx).
- Reproducir: filtrar o cambiar de página: la lista vieja queda sin indicación hasta que llega la respuesta, y al paginar la vista queda abajo.
- Corrección: estado "refrescando" (opacidad reducida y texto "Actualizando…") y `window.scrollTo({ top: 0 })` al cambiar de página.
- Hecho cuando: se ve que se está cargando y, al paginar, se vuelve al inicio.

### FC-20 Login y arranque: estados de carga y errores
- Prioridad: media. Tipo: Corrección menor.
- Archivos: `frontend/src/pages/Login.tsx:30-37`, `frontend/src/components/Layout.tsx:16`.
- Reproducir: en el login, apretar "Ingresar" varias veces: se puede enviar dos veces, sin indicación. El error no se anuncia a lectores de pantalla. Al abrir el sistema con sesión, la pantalla queda en blanco mientras se verifica.
- Corrección: estado "Ingresando…" con botón deshabilitado, `role="alert"` en el error, `required` en los campos, opción de mostrar contraseña, y un indicador de carga en lugar de `return null` en Layout.
- Hecho cuando: no se puede reenviar, el error se anuncia y no hay pantalla en blanco.

### FC-21 Contraste del texto apagado y colores sueltos
- Prioridad: baja. Tipo: Corrección menor.
- Archivos: `frontend/src/index.css:7` (`--apagado`), y colores fijos en `:99`, `:152`, `:185`, `:206` (#fff, #8a6208, #6b4a00).
- Reproducir: medir el contraste de `.apagado` (#7A7566) sobre `--crema`: ronda 4,2:1, bajo el 4,5:1 recomendado para textos de 12-14 px (estimación, a confirmar con una herramienta).
- Corrección: oscurecer `--apagado` (por ejemplo, #6B6657) y pasar los colores sueltos a variables en `:root`.
- Hecho cuando: el texto apagado cumple 4,5:1 y no quedan colores fijos fuera de `:root`.

### FC-22 Negrita falsa en Fraunces
- Prioridad: baja. Tipo: Corrección menor.
- Archivos: `frontend/index.html` (carga solo peso 600), `frontend/src/index.css:46, 180, 237`.
- Reproducir: los `strong` con `font-family` Fraunces piden bold (700) y el navegador sintetiza la negrita.
- Corrección: `font-weight: 600` en esos `strong` (o cargar el peso 700).
- Hecho cuando: los títulos numéricos se ven con la tipografía real, sin engrosado artificial.

### FC-23 Inconsistencias de estilo de inputs y buscador sin label
- Prioridad: baja. Tipo: Corrección menor.
- Archivos: `frontend/src/index.css:61-69` (`.search` píldora, radio 999 px) frente a `:152` (inputs de 10 px); `frontend/src/pages/Productos.tsx:123-126`.
- Reproducir: comparar el buscador con los demás campos. El buscador solo tiene placeholder, sin `aria-label`.
- Corrección: unificar radios (o documentar que el buscador es la excepción) y agregar `aria-label="Filtrar productos"`.
- Hecho cuando: el buscador tiene nombre accesible y el criterio de bordes es consistente.

### FC-24 Jerarquía de títulos y título de pestaña por ruta
- Prioridad: baja. Tipo: Corrección menor.
- Archivos: `frontend/src/pages/Productos.tsx:165` (`h3` bajo `h1` sin `h2`), `frontend/src/components/PageHead.tsx`.
- Reproducir: inspeccionar los títulos de Productos; la pestaña siempre dice "Don Antonio".
- Corrección: usar `h2` para el nombre del producto (ajustando estilos) y actualizar `document.title` por pantalla.
- Hecho cuando: la jerarquía no salta niveles y el título de la pestaña indica la pantalla.

### FC-25 Errores de campo sin `aria-describedby` / avisos sin `role`
- Estado: PARCIAL: resuelto en el formulario de producto (`aria-describedby` y regiones `status`). Faltan `SaleFormModal.tsx` y `LabelModal.tsx`.
- Prioridad: baja. Tipo: Corrección menor.
- Archivos: `frontend/src/components/ProductFormModal.tsx` (`textField` y campos con `.error`), `SaleFormModal.tsx`, `LabelModal.tsx`.
- Reproducir: provocar un error de campo con un lector de pantalla: no se asocia el mensaje con el campo.
- Corrección: `aria-describedby` apuntando al `id` del mensaje y `role="alert"` o `aria-live` en los avisos.
- Hecho cuando: un lector de pantalla anuncia el error al enfocar el campo.

### FC-26 El botón "+" sin texto visible
- Prioridad: baja. Tipo: Corrección menor.
- Archivos: `frontend/src/components/AddMenu.tsx:29-36`.
- Reproducir: un usuario nuevo ve solo un "+" amarillo sin saber qué hace.
- Corrección: texto o tooltip visible ("Añadir") junto al botón o al pasar el mouse.
- Hecho cuando: se entiende la función del botón sin hacer clic.

### FC-34 Ampliar cobertura de tests de frontend
- Prioridad: media. Tipo: Corrección menor.
- Archivos: tests nuevos junto a los componentes (vitest + Testing Library + Playwright, ya instalados por sasuke).
- Reproducir: hoy los modales y los estados vacío/error no tienen cobertura suficiente.
- Corrección: agregar tests de:
  - `Modal` (Escape, clic afuera, botón ×, foco).
  - `AddMenu` (abrir, cerrar, elegir cada opción).
  - `ProductFormModal`, `SaleFormModal`, `LabelModal` (validaciones, estados de carga/error/éxito, sugerencias).
  - Estados vacío, cargando y error de Productos y Ventas, incluido el caso de error sin mostrar el mensaje de "vacío".
  - Un flujo e2e con Playwright (login, cargar producto, nueva venta, etiqueta) con la API simulada.
- Hecho cuando: los tests corren y pasan en `npm test` y `npm run test:e2e`, sin depender de datos reales.

---

## Requieren decisión del usuario (FC-27 a FC-33)

### FC-27 Bloquear el cierre del modal mientras se guarda
- Estado: PARCIAL: opción A (`bloqueado` en `Modal`) en el formulario de producto y en "Nueva venta". Faltan la carga por Excel (`ImportModal.tsx`) y etiquetas (`LabelModal.tsx`).
- Prioridad: media. Tipo: Requiere decisión.
- Archivos: `frontend/src/components/Modal.tsx:9-19` y los modales que lo usan.
- Reproducir: tocar "Guardar" y enseguida Escape o clic en el fondo: el modal se cierra y no se sabe si se guardó (importación: confirmación en curso).
- Opciones: (A) ignorar el cierre mientras hay una petición en curso (se agrega una propiedad `bloqueado` a `Modal`); (B) dejar cerrar pero mostrar el resultado igual con un aviso en la página.
- Pregunta: ¿preferís bloquear el cierre mientras guarda (A) o permitir cerrar y avisar el resultado después (B)?
- Hecho cuando: el comportamiento elegido funciona en los 4 modales con formulario.

### FC-28 Confirmar al cerrar un modal con datos sin guardar
- Estado: PARCIAL: opción A (confirmación si hay cambios) solo en el formulario de producto. Falta `SaleFormModal.tsx`; en "Nueva venta" se decidió por ahora no agregarla.
- Prioridad: media. Tipo: Requiere decisión.
- Archivos: `frontend/src/components/Modal.tsx:15` (clic en el fondo), `ProductFormModal.tsx`, `SaleFormModal.tsx`.
- Reproducir: completar un producto o una venta y hacer clic accidental fuera del modal: se pierde todo.
- Opciones: (A) pedir confirmación solo si hay cambios sin guardar; (B) cerrar solo con la × o Cancelar (no con clic afuera); (C) dejar como está.
- Pregunta: ¿cómo preferís evitar la pérdida de datos por un clic accidental?
- Hecho cuando: la opción elegida está implementada y probada.

### FC-29 Texto de ayuda del "Precio del costo"
- Estado: HECHO: opción A: texto de ayuda debajo del campo.
- Prioridad: baja. Tipo: Requiere decisión.
- Archivos: `frontend/src/components/ProductFormModal.tsx:252`.
- Reproducir: abrir "Añadir un nuevo producto": el placeholder "Vacío = no se informa; '-' = sin costo" se corta en el campo y es poco claro.
- Opciones: (A) texto de ayuda debajo del campo con redacción simple; (B) selector "Sin costo / No informar / Monto"; (C) dejar el placeholder y acortarlo.
- Pregunta: ¿qué redacción o forma de carga prefieren para el costo (texto de negocio)?
- Hecho cuando: el texto completo se lee sin cortarse y se entiende el significado de vacío y "-".

### FC-30 Ventas como tarjetas en móvil
- Prioridad: baja. Tipo: Requiere decisión.
- Archivos: `frontend/src/pages/Ventas.tsx:82-115`, `frontend/src/index.css:221-226`.
- Reproducir: ver Ventas en pantalla angosta (ver FC-06 para la solución mínima).
- Opciones: (A) mantener la tabla con scroll horizontal (FC-06); (B) mostrar cada venta como tarjeta en ≤640 px.
- Pregunta: dado que el sistema es de escritorio, ¿vale la pena la vista de tarjetas? Se puede preparar un mockup.
- Hecho cuando: la opción elegida está implementada y probada en 375 px.

### FC-31 Detalle del gráfico al tocar una barra
- Prioridad: baja. Tipo: Requiere decisión.
- Archivos: `frontend/src/pages/Dashboard.tsx:16-24`.
- Reproducir: en un dispositivo táctil, el detalle de cada día (`<title>`) no se puede ver porque solo aparece al pasar el mouse.
- Opciones: (A) mostrar el detalle del día seleccionado debajo del gráfico al tocar; (B) tabla alternativa de los últimos 30 días; (C) no hacerlo (sistema de escritorio).
- Pregunta: ¿se necesita ver ese detalle en táctil?
- Hecho cuando: la opción elegida funciona con mouse, teclado y táctil.

### FC-32 Enter con lector de código de barras en "Nueva venta"
- Prioridad: alta. Tipo: Requiere decisión.
- Archivos: `frontend/src/components/SaleFormModal.tsx:113-116` (buscador con `autoFocus`) y `agregar` (~línea 85).
- Reproducir: en "Nueva venta", escanear un código: el lector escribe el código y manda Enter, pero el producto no se agrega; hay que hacer clic en la sugerencia.
- Opciones: (A) con Enter, si hay coincidencia exacta de código (o una sola sugerencia), agregarla al carrito; (B) solo coincidencia exacta de código; (C) no cambiar.
- Pregunta: ¿usan lector de código de barras en la caja? ¿Qué debe pasar si el código no existe (mensaje de error) o si ya está en el carrito (sumar 1 o avisar)?
- Hecho cuando: escanear un código agrega el producto sin usar el mouse, y los casos no encontrado y repetido están definidos y probados.

### FC-33 Mostrar nombres en lugar de códigos en confirmaciones y títulos
- Prioridad: baja. Tipo: Requiere decisión.
- Archivos: `frontend/src/pages/Productos.tsx:221-223` ("¿Eliminar el producto 1234?"), `frontend/src/components/ProductFormModal.tsx` (título "Editar producto {código}").
- Reproducir: eliminar o editar un producto: el mensaje muestra solo el código.
- Opciones: (A) "{nombre} ({código})"; (B) solo nombre; en eliminación múltiple, listar los primeros nombres y "y N más".
- Pregunta: ¿cómo prefieren que se identifique el producto en estos textos (son textos de negocio)?
- Hecho cuando: las confirmaciones destructivas permiten saber qué producto se afecta sin recordar el código.

---

## Seguimiento de la revisión de C1/C2 (FC-35, FC-36)

### FC-35 Unificar el pie de los modales en un componente `ModalPie`
- Prioridad: baja. Tipo: Corrección menor.
- Archivos: nuevo `frontend/src/components/ModalPie.tsx`; reemplazar el bloque repetido en `ProductFormModal.tsx` (~L268-279), `SaleFormModal.tsx` (~L182-191) y `LabelModal.tsx` (~L189-200).
- Reproducir: abrir los 3 modales y comparar el código: cada uno repite el bloque `modal-pie` (mensaje de error con `role="alert"`, mensaje de éxito con `role="status"` y `.acciones`).
- Corrección: extraer `ModalPie({ error, exito, children })` que renderice el error, el éxito y `.acciones` (con `children` = botones) dentro de `.modal-pie`, y usarlo en los 3 modales.
- Hecho cuando: los 3 modales usan `ModalPie`, el aspecto y el comportamiento no cambian, y los tests y el build pasan.

### FC-36 Pie fijo (`modal-pie`) también en ImportModal
- Prioridad: baja. Tipo: Corrección menor (puede hacerse junto con FC-35).
- Archivos: `frontend/src/components/ImportModal.tsx` (~L87, 108, 124, los `.acciones` de cada fase).
- Reproducir: importar un Excel con muchos errores o advertencias: si el resumen se alarga, los botones ("Cancelar carga", "Continuar") quedan fuera de pantalla y hay que hacer scroll para alcanzarlos.
- Corrección: usar el mismo pie fijo que los otros 3 modales (`.modal-pie`, o `ModalPie` si FC-35 ya está hecho) en las tres fases (elegir, revisar, listo).
- Hecho cuando: en cualquier fase los botones quedan siempre visibles al pie del modal, aunque la lista de errores sea larga.

## Hallazgo de ino (FC-37)

### FC-37 Tab en el campo nombre entra a cada sugerencia (hasta 10 paradas de Tab)
- Estado: HECHO: opción (b) en la carga de producto. Venta y etiquetas quedan sin cambios a propósito.
- Prioridad: baja. Tipo: Requiere decisión de UX. Origen: hallazgo de ino.
- Archivo: `frontend/src/components/SuggestionList.tsx`.
- Reproducir: escribir en el campo nombre hasta que aparezcan sugerencias y presionar Tab: el foco pasa por cada botón de sugerencia (hasta 10 paradas) antes de llegar al campo siguiente.
- Opciones: (a) dejarlo así; (b) botones de sugerencias con `tabIndex={-1}` + navegación con flechas arriba/abajo y Enter.
- Hecho cuando: se decide la opción y, si es (b), Tab salta directo al campo siguiente y las flechas/Enter permiten elegir una sugerencia.

## Cobro (FC-38)

### FC-38 Venta abierta: se cobra el precio nuevo aunque la pantalla muestre el viejo
- Estado: PENDIENTE: no resolver hasta que el usuario lo indique.
- Prioridad: media. Tipo: Requiere decisión.
- Archivos: `frontend/src/components/SaleFormModal.tsx` (`preciosPeso` / `subtotalCents`).
- Reproducir: abrir "Nueva venta" con un producto en el carrito, cambiar su precio desde otra pestaña u otro equipo y registrar la venta: el backend cobra el precio nuevo, pero la pantalla sigue mostrando el viejo (también el vuelto).
- Posible solución: enviar con la venta el total esperado y que el backend la rechace si difiere, para mostrar los precios actualizados.
- Hecho cuando: nunca se registra una venta por un importe distinto del que se vio en pantalla.
