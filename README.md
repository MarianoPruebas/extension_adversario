# Adversario: prueba de concepto

Extensión de VS Code en JavaScript, sin dependencias. Un adversario busca fallos en HTML, CSS y JavaScript, y un árbitro los filtra. Un redactor explica cada fallo para que se entienda sin conocer el código. Un corrector propone parches mínimos y el adversario los revisa. Cada paso es una llamada separada a GitHub Copilot o a Claude Code, según el motor elegido. Tu código solo cambia si pulsas Aplicar.

## Instalarla
1. Descarga el fichero `.vsix` de la [última release](https://github.com/MarianoPruebas/extension_adversario/releases/latest).
2. En VS Code, abre la vista Extensiones, pulsa el menú `...` y elige "Instalar desde VSIX...".

A partir de ahí se actualiza desde VS Code. Al abrirlo y cada seis horas mira si hay una release nueva. Si la hay, VS Code te avisa una vez, y la oferta se queda en el tablero y en el icono de la barra lateral. También puedes lanzar "Adversario: buscar actualizaciones". Nada se instala sin que pulses Actualizar. La búsqueda automática se apaga en el ajuste `adversario.buscarActualizaciones`.

## Publicar una versión
1. Sube `version` en `package.json`, por ejemplo a `0.0.6`, y llévalo a `main`.
2. En GitHub, crea una release con la etiqueta `v0.0.6` y escribe las novedades.
3. Una acción de GitHub pasa las pruebas, crea el `.vsix` y lo adjunta. Hasta que no está adjunto, la versión no se ofrece a nadie.

Las versiones marcadas como "pre-release" no se ofrecen. No cambies `name` ni `publisher` en `package.json`: VS Code la trataría como otra extensión. El repositorio tiene que ser público, porque la búsqueda se hace sin credenciales.

## Probarla en desarrollo
1. Clona o descarga este repositorio y abre su carpeta en VS Code, con Copilot iniciado.
2. Pulsa F5. Se abre otra ventana de VS Code con la extensión cargada.
3. En esa ventana, abre la carpeta `ejemplo` y el fichero `app.js`.
4. Abre la paleta de comandos y lanza "Adversario: revisar la carpeta del fichero activo". Acepta el permiso para usar Copilot.
5. Compara el resultado con `ejemplo/FALLOS.md`.
6. Repite con `ejemplo-antiguo` y `pedidos.js`. Lleva ocho fallos, siete trampas y sus normas de la casa.

También puedes escribir `@adversario` en el chat, seguido de la especificación que debe cumplir el código.

## Usar Claude Code en lugar de Copilot
1. Instala la extensión Claude Code de VS Code e inicia sesión en ella.
2. En la paleta de comandos, lanza "Adversario: elegir motor (Copilot o Claude Code)".
3. Revisa como siempre. El modelo se cambia en el ajuste `adversario.claude.modelo`.

Claude Code se ejecuta sin herramientas: recibe el texto de los ficheros y contesta, pero no puede leer ni cambiar nada. Cada llamada cuenta para los límites de tu plan de Claude.

## El tablero
Pulsa el icono del escudo en la barra lateral, o lanza "Adversario: abrir el tablero". Muestra cuántos fallos hay de cada gravedad y una ficha por fallo, con su explicación y los botones para ver el código, pedir un parche o descartarlo. Pulsa una cifra para ver solo los fallos de esa gravedad.

El parche se decide sin salir del tablero: la ficha enseña lo que se quita y lo que se pone, con los botones para aplicarlo o rechazarlo. "Ver código" y "Comparar en el editor" abren el fichero en otra columna, al lado.

## Qué hace
- Revisa juntos los ficheros de la carpeta activa, sin subcarpetas, hasta unos 60.000 caracteres.
- Subraya los hallazgos. Con la bombilla los aceptas o los descartas con un motivo.
- Lo descartado no vuelve a salir mientras no cambie esa línea y el modelo lo clasifique con el mismo tipo. Ojo: también oculta otro fallo del mismo tipo en esa misma línea.
- Con la bombilla, "Proponer parche" pide un arreglo mínimo. El adversario lo ataca y, si lo rechaza, el corrector lo reintenta hasta tres veces. Después ves las diferencias en la ficha del tablero y decides ahí. Los cambios quedan sin guardar, así que puedes deshacerlos.
- Si aplicas un parche, pide de nuevo los demás: se hacen siempre sobre el código actual.
- La explicación de cada fallo sigue `plantilla-explicacion.md`: qué se ve, por qué pasa, por qué importa y cómo se arregla. Se puede desactivar en los ajustes.
- El panel de salida "Adversario" muestra lo que se descartó y por qué.

## Dónde guarda las cosas
En la carpeta `.adversario` del proyecto revisado: `decisiones.jsonl` y `deuda-conocida.json`. Si pones ahí tu propio `catalogo-front.md`, `normas-de-la-casa.md` o `plantilla-explicacion.md`, sustituyen a los de la extensión.

## Privacidad
El código de la carpeta se envía a Copilot o a Claude, según el motor. Comprueba que vuestra licencia lo permite antes de usarlo con código de la empresa.

## Pruebas
`npm test` prueba el motor y la extensión con un modelo simulado.
