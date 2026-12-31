# Fallos puestos a propósito

El adversario no lee este fichero. Úsalo para medir cuántos encuentra.

1. app.js, línea 3: el nombre de la URL entra por innerHTML (inyección de código).
2. app.js, línea 9: gastos.value es texto y se concatena. Con 2 unidades y 5 de gastos sale 205, no 25.
3. app.js, línea 15: no hay protección contra el doble envío.
4. app.js, línea 19: no se comprueba respuesta.ok ni se trata el error de red.
5. app.js, línea 20: busca "mensajes", pero en el HTML el id es "mensaje".
6. estilos.css, línea 3: el foco del teclado no se ve.
