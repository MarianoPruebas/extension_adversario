// Los textos vienen de un modelo: se pintan siempre como texto, nunca como HTML.
const vscode = acquireVsCodeApi();
const raiz = document.getElementById('tablero');
const GRAVEDADES = [['alta', 'graves', 'Alta'], ['media', 'medios', 'Media'], ['baja', 'leves', 'Baja']];
const PASOS = [['adversario', 'El adversario busca fallos'], ['arbitro', 'El árbitro descarta los dudosos'], ['redactor', 'El redactor los explica']];
let estado = { fase: 'vacio' };
let vista = { filtro: null, abiertas: null, revision: null, ...vscode.getState() };
// Ficha con el formulario del motivo abierto: { id, accion: 'descartar' | 'rechazar' }.
let formulario = null;
let motivo = '';

const pulsar = (accion, datos = {}) => vscode.postMessage({ accion, ...datos });
const guardar = (cambios) => { vista = { ...vista, ...cambios }; vscode.setState(vista); };

function el(etiqueta, props = {}, ...hijos) {
  const n = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, '');
    else if (v !== false && v != null) n.setAttribute(k, v);
  }
  n.append(...hijos.filter((h) => h != null && h !== false));
  return n;
}

const boton = (texto, onclick, props = {}) => el('button', { type: 'button', onclick, ...props }, texto);

function cabecera() {
  const { carpeta, motor, ficheros = [], hora, fase } = estado;
  const datos = [carpeta, ficheros.length && `${ficheros.length} ${ficheros.length === 1 ? 'fichero' : 'ficheros'}`, hora && `revisado a las ${hora}`].filter(Boolean).join(', ');
  return el('header', { class: 'cabecera' },
    el('div', {},
      el('h1', {}, 'Adversario'),
      datos && el('p', { class: 'datos' }, datos),
      el('p', { class: 'datos' }, `Revisa con ${motor}. `, boton('Cambiar', () => pulsar('motor'), { class: 'enlace', id: 'motor', disabled: fase === 'revisando' }))),
    fase === 'listo' && boton('Revisar de nuevo', () => pulsar('revisar'), { class: 'principal', id: 'revisar', disabled: estado.ocupado }));
}

function resumen(hallazgos) {
  return el('div', { class: 'resumen', role: 'group', 'aria-label': 'Filtrar por gravedad' },
    ...GRAVEDADES.map(([g, plural]) => {
      const n = hallazgos.filter((h) => h.severidad === g).length;
      return el('button', {
        type: 'button', id: `filtro-${g}`, class: `cifra ${g}`, disabled: !n, 'aria-pressed': String(vista.filtro === g),
        onclick: () => { guardar({ filtro: vista.filtro === g ? null : g }); pintar(); },
      }, el('b', {}, String(n)), n === 1 ? plural.slice(0, -1) : plural);
    }));
}

const FORMULARIOS = {
  descartar: { pregunta: '¿Por qué no es un problema? No volverá a salir mientras esa línea no cambie.', enviar: 'Descartar fallo', obligatorio: true },
  rechazar: { pregunta: '¿Por qué no te convence el parche? (opcional)', enviar: 'Rechazar parche', obligatorio: false },
};

function pedirMotivo(id, accion) {
  formulario = { id, accion };
  motivo = '';
  pintar();
  document.getElementById(`motivo-${id}`).focus();
}

function formularioMotivo({ id, accion }) {
  const { pregunta, enviar, obligatorio } = FORMULARIOS[accion];
  const entrada = el('input', { id: `motivo-${id}`, type: 'text', required: obligatorio, oninput: (e) => { motivo = e.target.value; } });
  entrada.value = motivo;
  return el('form', {
    class: 'motivo',
    onsubmit: (e) => { e.preventDefault(); if (obligatorio && !motivo.trim()) return; formulario = null; pulsar(accion, { id, motivo: motivo.trim() }); },
  },
  el('label', { for: `motivo-${id}` }, pregunta),
  entrada,
  el('div', { class: 'botones' },
    el('button', { type: 'submit', class: 'principal' }, enviar),
    boton('Cancelar', () => { formulario = null; pintar(); document.getElementById(`${accion}-${id}`)?.focus(); })));
}

const SIGNOS = { '-': ['quita', 'Se quita: '], '+': ['pone', 'Se pone: '], ' ': ['', ''] };

function parche({ explicacion, ficheros }) {
  return el('section', { class: 'parche', 'aria-label': 'Parche propuesto' },
    el('h3', {}, 'Parche propuesto'),
    explicacion && el('p', {}, explicacion),
    el('p', { class: 'leyenda' }, el('span', { class: 'quita' }, '− lo que se quita'), el('span', { class: 'pone' }, '+ lo que se pone')),
    ...ficheros.map((f) => el('figure', {},
      el('figcaption', {}, f.nombre),
      el('div', { class: 'diferencias', tabindex: '0', role: 'group', 'aria-label': `Cambios en ${f.nombre}` },
        ...f.bloques.map((b) => el('div', { class: 'bloque' }, ...b.map(({ signo, linea, texto }) => el('div', { class: `fila ${SIGNOS[signo][0]}` },
          el('span', { class: 'numero', 'aria-hidden': 'true' }, String(linea)),
          el('span', { class: 'signo', 'aria-hidden': 'true' }, signo === '-' ? '−' : signo),
          el('code', {}, SIGNOS[signo][1] && el('span', { class: 'oculto' }, SIGNOS[signo][1]), texto)))))))));
}

function botones(h) {
  if (formulario?.id === h.id) return formularioMotivo(formulario);
  if (h.parche) {
    return el('div', { class: 'botones' },
      boton('Aplicar parche', () => pulsar('aplicar', { id: h.id }), { id: `aplicar-${h.id}`, class: 'principal' }),
      boton('Rechazar parche', () => pedirMotivo(h.id, 'rechazar'), { id: `rechazar-${h.id}` }),
      boton('Comparar en el editor', () => pulsar('comparar', { id: h.id }), { id: `comparar-${h.id}`, class: 'enlace' }));
  }
  if (h.pidiendo) {
    return el('div', { class: 'botones' },
      el('p', { class: 'preparando', role: 'status' }, el('i', { 'aria-hidden': 'true' }), 'El corrector propone y el adversario lo revisa…'),
      boton('Cancelar', () => pulsar('cancelar', { id: h.id }), { id: `cancelar-${h.id}` }));
  }
  return el('div', { class: 'botones' },
    boton('Pedir parche', () => pulsar('parche', { id: h.id }), { id: `parche-${h.id}`, class: 'principal', disabled: estado.ocupado }),
    boton('Ver código', () => pulsar('codigo', { id: h.id }), { id: `codigo-${h.id}` }),
    boton('Descartar', () => pedirMotivo(h.id, 'descartar'), { id: `descartar-${h.id}` }));
}

function ficha(h) {
  const nombre = GRAVEDADES.find(([g]) => g === h.severidad)[2];
  return el('details', {
    class: `ficha ${h.severidad}`, open: vista.abiertas.includes(h.id),
    ontoggle: (e) => guardar({ abiertas: e.target.open ? [...new Set([...vista.abiertas, h.id])] : vista.abiertas.filter((x) => x !== h.id) }),
  },
  el('summary', { id: `ficha-${h.id}` },
    el('span', { class: 'gravedad' }, nombre),
    el('h2', { class: 'titulo' }, h.titulo),
    el('span', { class: 'lugar' }, `${h.fichero}:${h.linea}`)),
  el('div', { class: 'cuerpo' },
    el('pre', {}, h.codigo.trim()),
    ...h.partes.map((p) => el('div', { class: 'parte' }, el('h3', {}, p.nombre), el('p', {}, p.texto))),
    h.sinParche && el('p', { class: 'nota', role: 'status' }, el('b', {}, 'No hay parche. '), h.sinParche),
    h.parche && parche(h.parche),
    botones(h)));
}

function aviso(titulo, texto, extra, clase = '') {
  return el('section', { class: `aviso ${clase}`, role: 'status' }, el('h2', {}, titulo), texto && el('p', {}, texto), extra);
}

function actualizacion() {
  const { version, actual, fase, error } = estado.actualizacion ?? {};
  if (!version) return null;
  if (fase === 'instalando') return el('p', { class: 'nota version', role: 'status' }, `Instalando la versión ${version}…`);
  if (fase === 'instalada') {
    return el('p', { class: 'nota version', role: 'status' }, el('b', {}, `Versión ${version} instalada. `), 'Recarga la ventana para usarla; esta revisión se cerrará. ',
      boton('Recargar ahora', () => pulsar('recargar'), { class: 'enlace', id: 'recargar', disabled: estado.ocupado || estado.fase === 'revisando' }));
  }
  return el('p', { class: 'nota version', role: 'status' }, el('b', {}, `Hay una versión nueva: ${version}. `), `Tienes la ${actual}. `,
    error && `No se ha podido instalar: ${error} `,
    boton(error ? 'Intentarlo otra vez' : 'Actualizar', () => pulsar('actualizar'), { class: 'enlace', id: 'actualizar' }), ' ',
    boton('Ver novedades', () => pulsar('novedades'), { class: 'enlace', id: 'novedades' }));
}

function contenido() {
  const { fase, hallazgos = [], atendidos = 0, aplicado, descartados = 0, omitidos = [] } = estado;
  const revisar = (texto) => boton(texto, () => pulsar('revisar'), { class: 'principal', id: 'revisar' });
  if (fase === 'vacio') return [aviso('Todavía no hay ninguna revisión', 'Se revisan juntos el HTML, el CSS y el JavaScript de la carpeta del último fichero abierto.', revisar('Revisar ahora'))];
  if (fase === 'error') return [aviso('No se ha podido revisar', estado.error, revisar('Intentarlo otra vez'), 'error')];
  if (fase === 'revisando') {
    const actual = PASOS.findIndex(([p]) => p === estado.paso);
    return [aviso('Revisando el código', 'Suele tardar alrededor de un minuto.', el('ol', { class: 'pasos' },
      ...PASOS.map(([, t], i) => el('li', { class: i < actual ? 'hecho' : i === actual ? 'actual' : '' }, el('i', { 'aria-hidden': 'true' }), t))))];
  }
  const notas = [
    atendidos && `Has atendido ${atendidos} de ${atendidos + hallazgos.length}.`,
    descartados && `Descartados sin mostrarlos: ${descartados}.`,
    omitidos.length && `Sin revisar por tamaño: ${omitidos.join(', ')}.`].filter(Boolean).join(' ');
  const hecho = aplicado && el('p', { class: 'nota lista', role: 'status' }, el('b', {}, 'Parche aplicado '),
    `en ${aplicado.ficheros.map((f) => f.nombre).join(', ')}. El cambio queda sin guardar hasta que guardes el fichero. `, boton('Ver el cambio', () => pulsar('verAplicado'), { class: 'enlace', id: 'ver-aplicado' }));
  if (!hallazgos.length) return [hecho, aviso(atendidos ? 'Has atendido todos los fallos' : 'No se ha encontrado ningún fallo', notas)];
  const visibles = hallazgos.filter((h) => !vista.filtro || h.severidad === vista.filtro);
  return [resumen(hallazgos), hecho, notas && el('p', { class: 'avance' }, notas), ...visibles.map(ficha)];
}

function pintar() {
  const foco = document.activeElement?.id;
  const { hallazgos = [] } = estado;
  if (estado.fase === 'listo' && vista.revision !== estado.revision) {
    guardar({ revision: estado.revision, filtro: null, abiertas: [] });
    formulario = null;
  }
  if (vista.filtro && !hallazgos.some((h) => h.severidad === vista.filtro)) guardar({ filtro: null });
  raiz.replaceChildren(...[cabecera(), actualizacion(), ...contenido()].filter(Boolean));
  if (foco) document.getElementById(foco)?.focus();
}

// Lo que se pide desde la bombilla del editor también se abre en su ficha.
function mostrarNovedades(antes) {
  const novedad = (campo) => estado.hallazgos?.find((h) => h[campo] && !antes.hallazgos?.find((x) => x.id === h.id)?.[campo]);
  const h = novedad('parche') ?? novedad('sinParche') ?? novedad('pidiendo');
  if (!h || estado.fase !== 'listo') return;
  if (!vista.abiertas.includes(h.id) || (vista.filtro && vista.filtro !== h.severidad)) {
    guardar({ abiertas: [...new Set([...vista.abiertas, h.id])], filtro: null });
    pintar();
  }
  // Se ven los botones y, si el parche no cabe entero, su principio.
  const ficha = document.getElementById(`ficha-${h.id}`).parentElement;
  ficha.querySelector('.cuerpo > :last-child').scrollIntoView({ block: 'nearest' });
  const inicio = ficha.querySelector('.parche');
  if (inicio?.getBoundingClientRect().top < 0) inicio.scrollIntoView();
}

window.addEventListener('message', (e) => {
  const antes = estado;
  estado = e.data;
  pintar();
  mostrarNovedades(antes);
});
pulsar('lista');
