> Este documento recoge los **requisitos** de carga de productos. Cómo quedó implementado: [`api.md`](api.md), [`backend/carga-masiva.md`](backend/carga-masiva.md), [`backend/productos.md`](backend/productos.md) y [`frontend.md`](frontend.md).

# Carga de Productos
En este documento se especefica todo lo relacionado con el flujo de la carga de productos nuevos o existentes, asi mismo como la edicion o eliminacion de estos.

A modo de contexto se recuerda la siguiente estructura de los productos

Las caracteristicas iniciales de los productos a vender serian:
  * Nombre del producto
  * Codigo del producto (unico e inrrepetible)
  * Foto del producto (si corresponde)
  * Pesable o unitario
  * Precio ->
    - En caso de ser Pesable debe de aparecer 2 campos de precio:
      + Uno que sea para los 100 gr
      + Uno que sea para llevando 250 gr o más (también por cada 100 gr)
    - En caso de ser Unitaro, un unico campo de precio
  * Stock disponible
  * Ultimo ingreso de Stock

Las caracteristicas de la carga de stock seria:
  * Nombre y marca del producto ingresado
  * Codigo del producto (unico e inrrepetible)
  * Fecha del  ingreso
  * Precio del costo (opcional; vacio = no se informa, "-" = dejar sin costo)
  * Pesable o unitario
  * Precio ->
    - En caso de ser Pesable debe de aparecer 2 campos de precio:
      + Uno que sea para los 100 gr
      + Uno que sea para llevando 250 gr o más (también por cada 100 gr)
    - En caso de ser Unitaro, un unico campo de precio
  * Distribuidor
  * Cantidad ingresada

# Backend

En NodeJS se construira una API interna para la gestion y control de la carga de stocks de productos al sistema, asi como su edicion y eliminacion del mismo. Siguiendo los estandares de seguridad JWT, prevencion de inyeccion de codigo, Protocolos de cifrado y WAFs

## Carga de productos

Para la carga de un nuevo producto va a existir 2 formas de realizarlo. Una carga manual por producto o una carga masiva de productos.

### Carga manual

Se busca un endpoint POST en el cual se cargue las caracteristicas indicadas del STOCK para sumarlo a la DB y que aparezca en el sistema. Para ello los datos indispensables son:
  * Nombre y marca del producto ingresado (String)
  * Precio de venta (por unidad o peso segun corresponda) (Numerico Flotante)
  * Pesable o unitario (Solo esas 2 opciones)

Campo opcional: Precio del costo (Numerico flotante >= 0). En los unitarios es por unidad; en los pesables es el costo de la pieza completa. El peso de la pieza, la merma y los porcentajes de ganancia no van en la planilla: al importar se conservan. Si se deja vacio no se informa (producto nuevo: queda sin costo; producto existente: conserva el costo actual). Un guion "-" deja el producto sin costo (en un existente lo borra). En la carga masiva la columna costo sigue en la plantilla pero puede venir vacia o faltar.

Dicho endpoint debe responder con un 200 OK y devolver el codigo identificador del producto

En caso de una mala carga en los datos o faltaten de uno de los requeridos se mostrara el siguiente mensaje:

  "Falta cargar el siguiente dato: 'dato faltante'."
  "El valor cargado en 'dato cargado' es incorrecto."

### Carga y edicion masiva

Para este caso se implemente un flujo dry-run. 
La API debe de leer un archivo excel que contenga todos los datos de la **carga manual** mas los codigos de cada uno de los productos a agregar, leerlos y mandarle al cliente una validacion de los cambios para que acepte y añadirlos a la DB en una sola llamada (De forma eficiente para que no se caiga la misma, analizar mas adelante con el equipo infra y datos sobre limitar la cantidad de productos a sumar en una pasada.)

El unico archivo compatible para este proceso es un excel. Devolviendo un mensaje de error en caso de que se detecte otro formato.

Como se indica, una vez que el cliente manda el archivo y la API lo procese, se manda un 200 OK (o 202 segun se vea conveniente)con las advertencias correspondientes: 
  * warning (mandar siempre - se puede continuar con la carga): 
    - Revisar que no haya codigos de productos que existan en el sistema.
  * Error (No se puede continuar):
    - Valores en datos mal cargados (si es posible indicar en que producto esta mal cargado, mejor)
    - Codigos de productos duplicados
  
En esta carga, la responsabilidad esta 100% del lado del usuario, no se busca que el sistema se encargue de revisar si la sobreescritura de un producto existente haya sido a proposito o no.


Una vez que el usuario acepta y decide continuar con el proceso, se le pega a la DB con la query armada de los datos previamente adquiridos por el archivo (No se lee el archivo 2 veces seguidas).

## Edicion de productos

Un endponint FETCH donde con el codigo identificador de un producto, se pueda editar todos los campos del mismo.

Devolviento 200 Ok y el codigo identificador del mismo. O en caso de una mala carga, los mensajes de error correspondientes

## Eliminacion de productos

Un endpoint DELETE para la eliminacion de productos a partir de su codigo identificador. Siendo este posible eliminar uno o varios productos a partir de la lista de codigos que reciba.

Respondiendo un 200 Ok cuando todos los productos fueron eliminados de la DB. Un mensaje de advertencia si un codigo de identificacion no existia en la DB o un mensaje de error si el codigo de identificacion no cumple con el tipo o parametros de seguridad establecidos.


# Frontend


## Carga manual
A la hora de seleccionar 'añadir un nuevo producto' (Ver CONTEXTO_PROYECTO.md - Seccion 2). Se visualizara un formulario pop up con los siguientes campos a completar:
  * Nombre del producto
  * Marca del producto
  * Consumidor
  * Pesable o Unitario
  * Precio de venta ->
    - En caso de ser Pesable debe de aparecer 2 campos de precio:
      + Uno que sea para los 100 gr
      + Uno que sea para llevando 250 gr o más (también por cada 100 gr)
    - En caso de ser Unitaro, un unico campo de precio
  * Precio del costo (opcional; vacio = no se informa, "-" = dejar sin costo).

En caso de una carga completada, el formularo se borrara y aparecera un label indicando la carga sastifactoria del producto. En caso de que uno de los campos este incorrectos, se remarcara el mismo y se mostrara el mensaje de error correspondiente.

## Carga masiva
A la hora de selecionar 'Cargar varios productos' (Ver CONTEXTO_PROYECTO.md - Seccion 2). El cliente debe de cargar un archivo compatible. Al procesarse se mostrara un pop up con las advertencias correspondientes o Errores del archivo en caso de existir y se mostrara la opcion de continuar o cancelar la carga de productos.

Si se carga correctamente, se indicara la cantidad de productos nuevos añadidos.
En caso de que el formato del archivo no sea compatible con el sistema, se debe de indicar en un label ese mismo inconveniente al cliente.

## Edicion
A la hora de querer editar un producto, se mostrara en la pagina correspondiente (Ver CONTEXTO_PROYECTO.md - Seccion 2). Un formulario con todos los campos del producto, pudiendo el usuario editarlos a su gusto siempre y cuando se respeten los atributos de los mismos.

## Eliminacion

A la hora de seleccionar 'Eliminar producto/s' (Ver CONTEXTO_PROYECTO.md - Seccion 2) Se podra seleccionar del listado de productos, todo aquellos que se quieran borrar, cuando el cliente mande aceptar, se le mandara a la API el listado de codigos de identificacion de cada uno de esos productos.





# Decisiones de implementación (backend)

Detalle técnico y contrato de la API en [`backend/README.md`](../backend/README.md). Decisiones tomadas al implementar:

- **Categoría y descripción (rediseño del modelo)**: cada producto lleva una `categoria` (obligatoria) y una `descripcion` (opcional). Categorías iniciales: Fiambres, Lacteos, Pastas, Conservar, Bebidas y Veganos; el sistema permite sumar nuevas (`POST /categories`, o "+ Nueva categoría" en el formulario) y aparecen en el desplegable de la planilla de carga masiva. Productos ya cargados: los pesables pasaron a Fiambres; los unitarios quedan "sin categoría" hasta editarlos.
- **Tipo y categoría independientes**: el tipo (`pesable` / `unitario`) se elige al cargar (campo `tipo`, columna `tipo` en la planilla con desplegable) y se combina con cualquier categoría. El campo `precio` sirve para ambos: es el precio **por unidad** en un unitario y el precio **por kilo** en un pesable. Excepción: los pesables de *Fiambres* usan `precio_100g` y `precio_250g`, ambos por cada 100 g: el segundo se aplica desde 250 g y el total es `peso × precio / 100` (etiquetas y ventas). Los pesables de otras categorías calculan el total como `peso × precio por kilo / 1000`. Las categorías nuevas se cobran por kilo.
- **Una sola entidad**: toda carga (manual o fila de Excel) lleva `cantidad` (entero natural, 0 incluido, también en pesables). Código nuevo ⇒ se crea el producto; código existente ⇒ se actualizan sus datos y se **suma** la cantidad al stock.
- **Carga manual**: el código no se muestra; se autogenera (`P-000123`). Para sumar stock a uno existente se elige el producto del autocompletado por nombre (`GET /products/suggest`), se completan/modifican los datos y se suma la cantidad.
- **Ajuste manual de stock**: disponible para unitarios y pesables (`PATCH /products/:codigo/stock`). En la edición el campo aparece bloqueado y se habilita con el botón del candado.
- **Eliminación**: borrado lógico; mismo nombre+marca puede volver a cargarse después de eliminar.
- **Edición**: `PATCH` (no `FETCH`); no permite modificar `stock` ni el código.
- **Carga masiva, código opcional**: sin código y producto ya existente (mismo nombre+marca, no oferta) ⇒ advertencia con el código del sistema y se modifica ese producto; con código existente ⇒ advertencia indicando qué producto se modificará; sin código y producto nuevo ⇒ se genera el código al confirmar.
- **Dry-run**: responde 200 (síncrono). Solo se crea lote si no hay errores; el commit no vuelve a leer el archivo.
- Pendientes: categorías en la carga, límite definitivo de filas, campo "Consumidor" del formulario se interpreta como "Distribuidor".
