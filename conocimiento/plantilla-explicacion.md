# Plantilla para explicar un hallazgo

Quién lo lee: una persona que programa, pero que no ha visto este código y llega con prisa. No conoce las siglas del proyecto ni sabe qué hizo el revisor.

## Las cuatro partes
1. Qué se ve. Lo que nota quien usa la aplicación, con un ejemplo de datos concretos: qué hace, qué espera y qué obtiene.
2. Por qué pasa. El recorrido por el código, paso a paso y en orden, hasta llegar al fallo. Si depende de una regla del lenguaje o del navegador que no es evidente, explícala en una frase.
3. Por qué importa. La consecuencia real y a quién afecta. Di también con qué frecuencia ocurre: siempre, o solo en ciertas condiciones.
4. Cómo se arregla. La idea del arreglo en palabras y qué hay que vigilar al hacerlo. El código lo pone el parche.

## Cómo se escribe
- Frases completas, como se lo contarías a un compañero al lado. Nada de notas sueltas ni de flechas o símbolos en lugar de palabras.
- De dos a cuatro frases por parte. Una idea por frase.
- Antes de nombrar una función o variable, di qué hace.
- Explica los términos técnicos la primera vez que salen. Por ejemplo: "XSS, es decir, que alguien cuele código suyo en la página".
- Cada explicación se entiende sola, sin leer las demás ni citar números de hallazgo.
- No inventes. Si el código no dice qué pasa en el servidor o en el negocio, di que hay que comprobarlo.
- Sin dramatizar ni rellenar.
