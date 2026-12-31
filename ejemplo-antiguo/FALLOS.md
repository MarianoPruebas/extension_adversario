# Solución del ejemplo antiguo

Fallos reales, en pedidos.js:
- Línea 14: el mes sale desplazado uno.
- Línea 18: 1.234,50 se lee como 1,234.
- Línea 27: una respuesta antigua puede pisar a la nueva.
- Línea 31: cada búsqueda añade otro refresco automático.
- Línea 42: el cliente se inserta sin escapar.
- Línea 52: el botón Ver no funciona en ninguna fila.
- Línea 60: la clase "oculta" no existe en el CSS, es "ocultar".
- Línea 78: al borrar pedidos seguidos se salta alguno.

Trampas, parecen fallos y no lo son: jQuery sin cargar, PORTAL sin comprobar, notaHtml como HTML, == null, el detalle sin tratar errores, el catch vacío y el token en la petición.
