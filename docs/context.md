# Don Antonio - Local

Local familiar de Fiambres y almacen, vende alimentos caseros al por menor ubicado en Maritimo, Argentina.


Es necesario un sitio web para la administracion de ventas y compras de dichos productos para un control de stock de los mismos.

La idea es tener un panel principal que cuente con las metricas de las ventas generadas en el mes, su comparativa con el  mes anterior y los productos mas vendidos (pudiendo filtrar ese ranking entre ultima semana, mes y año.). En el mismo panel, un contenedor que cuente con un slider o los productos destacados o fijados por el usuario para saber el stock actual del mismo.

En el apartado de arriba, un buscador general.

Ademas otra pagina donde se puedan visualizar todas las ventas realizadas con los tickets de los mismo. Donde se podra ver en detalle una venta por su numero identicador, el ticket o factura generada y los productos vendidos en este.

Una tercera pagina donde se pueda visualizar los ingresos de stock de productos. Donde el usuario pueda cargar manualmente nuevo stock, con el precio que costo el ingreso, la fecha del mismo y la cantidad de productos ingresados.


Las caracteristicas iniciales de los productos a vender serian:
  * Nombre del producto
  * Codigo del producto (unico e inrrepetible)
  * Foto del producto (si corresponde)
  * Precio (por unidad o peso segun correponda)
  * Stock disponible
  * Ultimo ingreso de Stock
  * Pesable o unitario

Las caracteristicas de los tickets seria:
  * Foto/pdf del ticket digital
  * Hora y fecha de este
  * Lista de los productos vendidos
  * Precio final del ticket
  

Las caracteristicas de la carga de stock seria:
  * Nombre y marca del producto ingresado
  * Codigo del producto (unico e inrrepetible)
  * Fecha del  ingreso
  * Precio del costo (opcional; vacio = no se informa, "-" = dejar sin costo)
  * Precio de venta (por unidad o peso segun corresponda)
  * Pesable o unitario
  * Distribuidor 


El panel de los productos a vender, estos mismos serian unicos, siendo que no se pueda cargar un mismo producto a menos que se indique alguna oferta.

El panel del ingreso del stock, se podria tener multiples elementos de un mismo producto, siendo la diferencia el distribuidor y fecha y hora.


