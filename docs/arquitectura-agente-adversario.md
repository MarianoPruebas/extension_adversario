# Agente adversario para VS Code: propuesta de arquitectura

Fecha: 30 de diciembre de 2026
Estado: borrador de diseño, sin código todavía

## 1. Resumen

Una extensión de VS Code, apoyada en GitHub Copilot, que revisa código que no ha escrito ella y busca problemas reales. Un adversario ataca el código, un árbitro separa lo cierto del ruido y un corrector propone parches mínimos que acepta una persona.

La primera versión es una herramienta independiente. Integrarla en el flujo de Spec Driven Development queda para más adelante.

## 2. Contexto

- El equipo trabaja en VS Code con GitHub Copilot.
- La base de código es antigua, escrita por personas y con muchos colaboradores a lo largo de los años.
- En SAP no solo se programa en ABAP, así que el diseño debe cubrir varios lenguajes.
- Hay dos proyectos relacionados en marcha: un agente que mejora especificaciones y un canvas de Spec Driven Development. Son herramientas separadas que se complementan.

## 3. Principios

1. **Quien escribe no revisa.** Un agente que revisa su propio trabajo tiende a darse la razón.
2. **Contexto aislado.** El adversario recibe el código y, si existe, la especificación. Nunca el razonamiento de quien lo generó.
3. **Buscar y filtrar son tareas distintas.** Si un mismo agente hace las dos, se autocensura y deja de buscar en serio.
4. **El conocimiento vive en ficheros versionados**, no en los prompts.
5. **Toda corrección la acepta una persona**, al menos al principio.

## 4. Los papeles

| Papel | Qué recibe | Qué hace | Qué conoce |
|---|---|---|---|
| Adversario | Código y especificación, si la hay | Busca fallos y los documenta con evidencia | Buenas prácticas universales, por lenguaje |
| Árbitro | Hallazgos del adversario | Descarta el ruido y ordena por gravedad | Normas de la casa y excepciones |
| Corrector | Hallazgos aprobados, uno a uno | Propone un parche mínimo | El hallazgo y el código afectado |
| Persona | Hallazgos y parches | Acepta o rechaza, e indica el motivo | El uso real del sistema |

El adversario no debe conocer las excepciones de la casa. Si sabe que algo está permitido, deja de mirarlo. Es mejor que lo encuentre y que el árbitro lo descarte aplicando su regla. Si la norma cambia, el adversario no se toca.

## 5. Flujo

1. El usuario lanza la revisión sobre un fichero, un diff o una carpeta.
2. El adversario analiza el código con el catálogo de su lenguaje y devuelve hallazgos.
3. El árbitro filtra, clasifica y ordena.
4. El editor muestra los hallazgos en la línea exacta.
5. El usuario acepta, descarta o pide un parche.
6. El corrector propone un cambio que arregla ese fallo y nada más, sin refactorizar de paso.
7. El adversario revisa solo el parche: ¿se arregló?, ¿ha roto algo nuevo?
8. Si no pasa, vuelve al corrector, con un máximo de intentos. Si se agotan, sube a una persona.
9. La decisión final y su motivo quedan en el registro.

## 6. Criterios del árbitro

Se aplican en este orden:

1. **¿Hay evidencia concreta?** Línea exacta y un escenario de cómo falla. Sin escenario, se descarta.
2. **¿Qué impacto tiene?** Datos corruptos, autorizaciones o caídas del sistema van arriba. La estética, abajo.
3. **¿Es nuevo o ya existía?** Se compara con una foto del estado inicial. Lo antiguo se marca como deuda conocida, no como alarma.
4. **¿Choca con una convención de la casa?** Se consulta la lista de excepciones, que crece con lo que se va descartando.

## 7. Catálogo del adversario

### Dos niveles

- **Obligatorio:** lo que rompe cosas. Datos inconsistentes, autorizaciones que faltan, bloqueos sin liberar, un SELECT dentro de un bucle sobre una tabla enorme.
- **Sugerencia:** recomendaciones de estilo o diseño. Aquí entra Clean ABAP, que es una guía y no una obligación. Se etiqueta siempre como sugerencia, nunca como error.

En código antiguo se arranca con el nivel de sugerencias apagado, para que no tape lo importante.

El adversario no debe repetir lo que ya detecta el ATC. Su valor está en lo que una herramienta estática no ve: la lógica, los casos raros y si el código cumple la especificación.

### Un catálogo por lenguaje

| Lenguaje | Dónde se usa | Ejemplo de fallo |
|---|---|---|
| ABAP, clásico y ABAP Cloud con RAP | Backend | SELECT dentro de un bucle |
| CDS | Modelado de datos en ABAP y CAP | Por definir |
| SQLScript | Lógica en HANA | Cursor fila a fila donde cabe una operación en bloque |
| JavaScript y TypeScript | SAPUI5, Fiori y CAP con Node.js | HTML inyectado sin escapar |
| Java | CAP en BTP y NetWeaver Java | Por definir |

Más de nicho: Python en BTP y el low-code de SAP Build.

El árbitro y el registro son únicos para todos los lenguajes. Lo que puede fallar depende del lenguaje, pero la forma de juzgarlo no. Además, un árbitro único puede reconocer que dos hallazgos en capas distintas (Fiori, OData, CDS, ABAP) son el mismo problema.

## 8. Arquitectura de la extensión

| Capa | Contenido |
|---|---|
| Entrada | Participante de chat de Copilot (por ejemplo, `@adversario`) y comando de revisión |
| Motor | Adversario, árbitro y corrector, cada uno como llamada separada a los modelos de Copilot y con su propio contexto |
| Conocimiento | Ficheros en el repositorio |
| Presentación | Avisos en el editor, con acciones para aceptar, descartar o pedir parche |

El motor va separado de la extensión y devuelve los hallazgos en un formato fijo. Así se prueba sin interfaz y más adelante se puede conectar al canvas o a una pipeline.

### Formato de un hallazgo (propuesta)

```json
{
  "id": "H-0001",
  "fichero": "ruta/al/fichero",
  "linea": 120,
  "lenguaje": "abap",
  "tipo": "rendimiento",
  "nivel": "obligatorio",
  "severidad": "alta",
  "evidencia": "Qué ocurre en esa línea",
  "escenario": "Cómo y cuándo falla",
  "estado": "nuevo"
}
```

### Carpeta en el repositorio (propuesta)

```text
.adversario/
  catalogos/
    abap.md
    cds.md
    sqlscript.md
    javascript.md
    java.md
  normas-de-la-casa.md
  deuda-conocida.json
  decisiones.jsonl
```

## 9. Registro de decisiones

Una línea por decisión: qué encontró el adversario, de qué tipo era, qué decidió el árbitro, qué propuso el corrector y si la persona lo aceptó o lo rechazó, con el motivo.

Sirve para dos cosas:

- Los rechazos con motivo se convierten en normas de la casa para el árbitro.
- El porcentaje de aciertos por tipo de fallo indica dónde se puede dar más autonomía al corrector.

Se guarda en el repositorio porque así la experiencia viaja con el código.

## 10. Por qué el corrector no aplica cambios solo

- **Dependencias ocultas.** Otro programa, un job o una interfaz puede depender justo del comportamiento que parece un fallo.
- **Pocos tests.** En código antiguo suelen faltar, y sin ellos el agente no puede comprobar si ha roto algo.
- **Confianza medida.** Primero se recogen datos de aceptación. Después se da autonomía por tipo de fallo.

## 11. Referencias existentes

Localizadas en una búsqueda rápida, sin probarlas:

- **Adverse:** tres revisores en paralelo, revisión cruzada y síntesis final. Funciona con varios agentes de línea de comandos.
- **adversarial-code-review** (contrueCT): skill que detecta desviaciones de requisitos, alcance añadido y tests debilitados.
- **Swarm Engine:** orquestación de varios agentes, con extensión para VS Code.

## 12. Puntos abiertos

- Confirmar qué permite la API de modelos de Copilot en VS Code con la licencia del equipo: modelos, límites de uso y tamaño de contexto.
- Decidir cómo llega el código ABAP a VS Code.
- Elegir el primer lenguaje.
- Fijar el máximo de intentos del corrector.
- Acordar un formato de especificación común con el agente de specs y el canvas.

## 13. Primer paso propuesto

Un motor mínimo con adversario y árbitro, un solo lenguaje, sin corrector y con el nivel de sugerencias apagado. Se prueba sobre unos pocos programas reales y se mide cuántos hallazgos aceptaría una persona. Con ese dato se decide si merece la pena construir la interfaz.
