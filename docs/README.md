# Documentación de Don Antonio

Índice. Cada documento tiene un propósito; si buscás algo puntual, empezá por la columna "Cuándo leerlo".

## Visión general
| Documento | Cuándo leerlo |
|---|---|
| [`../README.md`](../README.md) | Para saber qué hace el sistema hoy y cómo levantarlo. |
| [`modelo-de-datos.md`](modelo-de-datos.md) | Para entender los objetos (producto, ingreso de stock, lote de carga, auditoría), sus atributos y reglas. |
| [`api.md`](api.md) | Para consumir o modificar la API: endpoints, cuerpos, respuestas y errores. |

## Código, archivo por archivo
| Documento | Cubre |
|---|---|
| [`backend/README.md`](backend/README.md) | Mapa del backend, capas y recorrido de una request. |
| [`backend/infraestructura.md`](backend/infraestructura.md) | `server`, `app`, `config`, `errors`, `http`, `db`, `auth`, `frontend`. |
| [`backend/dominio.md`](backend/dominio.md) | `domain/*`: validación, normalización, precios de etiqueta, clasificación. |
| [`backend/productos.md`](backend/productos.md) | Módulo de productos (`modules/products`). |
| [`backend/carga-masiva.md`](backend/carga-masiva.md) | Módulo de importación y lector de Excel (`modules/imports`, `excel/`). |
| [`backend/etiquetas-codigo.md`](backend/etiquetas-codigo.md) | Módulo de etiquetas e impresión (`modules/labels`, `printing/`). |
| [`backend/pruebas.md`](backend/pruebas.md) | Cómo están organizadas las pruebas y qué cubre cada una. |
| [`frontend.md`](frontend.md) | Toda la aplicación web: rutas, componentes, hooks y cliente de la API. |

## Requisitos y reglas de negocio
| Documento | Contenido |
|---|---|
| [`carga-productos.md`](carga-productos.md) | Requisitos de carga manual, masiva, edición y eliminación. |
| [`etiquetas.md`](etiquetas.md) | Requisitos y cálculo de las etiquetas de precio. |
| [`context.md`](context.md) | Pedido original del cliente (fuente de verdad del alcance). |
| [`CONTEXTO_PROYECTO.md`](CONTEXTO_PROYECTO.md) | Documento de traspaso: diseño, mock de Figma, preguntas abiertas. |

## Operación
| Documento | Contenido |
|---|---|
| [`../despliegue/GUIA-INSTALACION.md`](../despliegue/GUIA-INSTALACION.md) | Instalación en la PC del cliente, copias de seguridad y problemas frecuentes. |

## Convenciones del código
- **Idioma:** la interfaz y los mensajes están en español; los nombres de los campos de la API son en español (`codigo`, `nombre`, `precio_100g`...); las tablas de la base y la mayoría de los identificadores internos están en inglés (`products`, `stock_entries`).
- **Capas del backend:** `routes` (HTTP y validación de forma) → `service` (reglas de negocio) → `repo` (SQL). Las rutas nunca tocan la base directamente.
- **Errores esperados** se lanzan como `AppError` (con código estable); cualquier otro error se responde como 500 sin detalles.
- **Comentarios:** cada archivo empieza explicando para qué sirve; las funciones públicas llevan un comentario `/** ... */` con el "por qué".
- **Instrucciones para agentes:** viven SOLO en `.claude/CLAUDE.md` (versionado en git; el resto de `.claude/` se ignora). No crear un `CLAUDE.md` en la raíz: un clon nuevo ya trae el de `.claude/` y graphify lo reutiliza. Si un agente corre `graphify install` o `graphify claude install`, verificar que no recree el de la raíz. La sección `## graphify` debe quedar como último bloque de `.claude/CLAUDE.md`.
