# Catálogo del adversario: front clásico

## Obligatorio: rompe cosas
- Seguridad: datos externos (URL, formularios, API) insertados con innerHTML, insertAdjacentHTML o document.write; eval; claves o tokens en el código; mensajes postMessage sin comprobar el origen.
- Integración: JavaScript que busca ids, clases o atributos que no existen en el HTML; clases que el CSS no define y de las que depende el comportamiento; script que se ejecuta antes de que exista el DOM.
- Asincronía: promesas sin await o sin tratar el error; fetch sin comprobar response.ok; respuestas que llegan en otro orden; doble envío de un formulario.
- Lógica: null o undefined sin controlar; comparaciones con conversión implícita; textos sumados como números; listas vacías; fechas y zonas horarias.
- Recursos: listeners o temporizadores que se acumulan.
- Accesibilidad que impide usar la página: campos sin etiqueta, controles que no funcionan con teclado, foco invisible.

## Sugerencia: no rompe nada
- Nombres, orden, duplicación, var en lugar de const, uso de !important, HTML poco semántico.
