// Diferencias por líneas entre dos textos, en bloques con algo de contexto, para pintarlas en el tablero.
const CONTEXTO = 2;
const MAX_CELDAS = 4e6;

/** @returns {{signo: ' '|'-'|'+', linea: number, texto: string}[][]} las líneas quitadas llevan su número de antes; las demás, el de después */
function diferencias(antes, despues) {
  const a = antes.split(/\r?\n/);
  const b = despues.split(/\r?\n/);
  let ini = 0;
  while (ini < a.length && ini < b.length && a[ini] === b[ini]) ini++;
  let fin = 0;
  while (fin < a.length - ini && fin < b.length - ini && a[a.length - 1 - fin] === b[b.length - 1 - fin]) fin++;
  const n = a.length - ini - fin;
  const m = b.length - ini - fin;

  // Subsecuencia común más larga del tramo central. Si es enorme, se da por cambiado entero.
  const ancho = m + 1;
  const comparar = n * m <= MAX_CELDAS;
  const largo = comparar ? new Uint32Array((n + 1) * ancho) : null;
  if (comparar) {
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        largo[i * ancho + j] = a[ini + i] === b[ini + j]
          ? largo[(i + 1) * ancho + j + 1] + 1
          : Math.max(largo[(i + 1) * ancho + j], largo[i * ancho + j + 1]);
      }
    }
  }
  const filas = [];
  const igual = (j) => filas.push({ signo: ' ', linea: j + 1, texto: b[j] });
  for (let j = 0; j < ini; j++) igual(j);
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (comparar && i < n && j < m && a[ini + i] === b[ini + j]) { igual(ini + j); i++; j++; }
    else if (i < n && (!comparar || j >= m || largo[(i + 1) * ancho + j] >= largo[i * ancho + j + 1])) { filas.push({ signo: '-', linea: ini + i + 1, texto: a[ini + i] }); i++; }
    else { filas.push({ signo: '+', linea: ini + j + 1, texto: b[ini + j] }); j++; }
  }
  for (let k = b.length - fin; k < b.length; k++) igual(k);

  const bloques = [];
  let ultima = -Infinity;
  filas.forEach((f, k) => {
    if (f.signo === ' ') return;
    const desde = Math.max(k - CONTEXTO, ultima + 1, 0);
    if (!bloques.length || desde > ultima + 1) bloques.push([]);
    const hasta = Math.min(k + CONTEXTO, filas.length - 1);
    for (let x = desde; x <= hasta; x++) bloques.at(-1).push(filas[x]);
    ultima = Math.max(ultima, hasta);
  });
  return bloques;
}

module.exports = { diferencias };
