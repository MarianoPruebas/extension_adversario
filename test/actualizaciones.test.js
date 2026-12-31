const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { createHash } = require('node:crypto');

const VSIX = Buffer.from('instalable');
const HUELLA = `sha256:${createHash('sha256').update(VSIX).digest('hex')}`;
const release = (version, huella = HUELLA) => ({ tag_name: `v${version}`, html_url: 'https://pagina', assets: [{ name: 'a.vsix', browser_download_url: 'https://descarga', digest: huella }] });

function montar(t, { respuesta, guardado = {}, activa = true, modo = 1, elegir = [] }) {
  const m = { avisos: [], ordenes: [], peticiones: [], registro: [], guardado, abiertas: [] };
  const vscode = {
    ExtensionMode: { Production: 1, Development: 2 }, ProgressLocation: {},
    Uri: { file: (p) => ({ fsPath: p }), parse: (u) => u }, env: { openExternal: (u) => m.abiertas.push(u) },
    window: { showInformationMessage: async (x) => { m.avisos.push(x); return elegir.shift(); }, withProgress: (_o, f) => f() },
    workspace: { getConfiguration: () => ({ get: () => activa }) },
    commands: { executeCommand: async (n, uri) => { m.ordenes.push([n, uri && fs.readFileSync(uri.fsPath, 'utf8')]); } } };
  t.mock.method(globalThis, 'fetch', async (url) => {
    m.peticiones.push(url);
    if (url === 'https://descarga') return new Response(VSIX);
    return typeof respuesta === 'number' ? new Response('{}', { status: respuesta }) : Response.json(respuesta);
  });
  const original = Module._load;
  delete require.cache[require.resolve('../actualizaciones')];
  Module._load = (n, ...a) => (n === 'vscode' ? vscode : original(n, ...a));
  try { Object.assign(m, require('../actualizaciones')); } finally { Module._load = original; }
  m.carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'adv-'));
  m.a = m.crearActualizador({
    salida: { appendLine: (x) => m.registro.push(x) }, alCambiar() {},
    context: {
      extensionMode: modo, globalStorageUri: { fsPath: m.carpeta },
      extension: { packageJSON: { version: '0.0.5', repository: { url: 'https://github.com/x/y.git' } } },
      globalState: { get: (_k, d) => m.guardado ?? d, update: async (_k, v) => { m.guardado = v; } } } });
  m.sola = async () => { m.a.iniciar(); await new Promise((r) => setTimeout(r, 30)); m.a.dispose(); };
  return m;
}

test('compara versiones por números, no como texto', (t) => {
  const { esPosterior } = montar(t, { respuesta: 404 });
  assert.ok(esPosterior('0.0.10', '0.0.9') && esPosterior('v1.0.0', '0.9.9'));
  assert.ok(!esPosterior('0.0.5', '0.0.5') && !esPosterior('0.9.9', '1.0.0') && !esPosterior('beta', '0.0.1') && !esPosterior(undefined, '0.0.1'));
});

test('avisa sola una vez por versión y la deja en el tablero', async (t) => {
  const m = montar(t, { respuesta: release('0.0.6') });
  await m.sola();
  assert.deepEqual(m.peticiones, ['https://api.github.com/repos/x/y/releases/latest']);
  assert.match(m.avisos[0], /0\.0\.6.*0\.0\.5/);
  assert.deepEqual(m.ordenes, [], 'no instala nada sin permiso');
  await m.sola();
  assert.equal(m.avisos.length, 1);
  assert.equal(m.peticiones.length, 1, 'no vuelve a consultar antes de seis horas');
  assert.equal(m.a.estado().version, '0.0.6');
});

test('actualizar instala el fichero descargado y ofrece recargar', async (t) => {
  const m = montar(t, { respuesta: release('0.0.6'), elegir: ['Actualizar', 'Recargar ahora'] });
  await m.sola();
  assert.deepEqual(m.ordenes, [['workbench.extensions.installExtension', 'instalable'], ['workbench.action.reloadWindow', undefined]]);
  assert.equal(m.a.estado().fase, 'instalada');
  assert.deepEqual(fs.readdirSync(m.carpeta), [], 'borra la descarga');
});

test('no instala un fichero alterado y permite reintentar', async (t) => {
  const m = montar(t, { respuesta: release('0.0.6', 'sha256:otra'), elegir: ['Actualizar'] });
  await assert.rejects(m.a.buscar(), /no coincide/);
  assert.deepEqual(m.ordenes, []);
  assert.equal(m.a.estado().fase, 'disponible');
  assert.match(m.a.estado().error, /no coincide/);
});

test('a mano dice si está al día, si no hay releases o si GitHub falla', async (t) => {
  const alDia = montar(t, { respuesta: release('0.0.5') });
  await alDia.a.buscar();
  assert.match(alDia.avisos[0], /al día/);
  assert.equal(alDia.a.estado(), undefined);
  const nada = montar(t, { respuesta: 404 });
  await nada.a.buscar();
  assert.match(nada.avisos[0], /no hay ninguna versión publicada/);
  const sinFichero = montar(t, { respuesta: { ...release('0.0.6'), assets: [] } });
  await sinFichero.a.buscar();
  assert.equal(sinFichero.a.estado(), undefined);
  await assert.rejects(montar(t, { respuesta: 403 }).a.buscar(), /dentro de una hora/);
});

test('sola no molesta: fallos al registro, y respeta el ajuste y el modo de desarrollo', async (t) => {
  const roto = montar(t, { respuesta: 500 });
  await roto.sola();
  assert.deepEqual(roto.avisos, []);
  assert.match(roto.registro[0], /500/);
  for (const caso of [{ activa: false }, { modo: 2 }]) {
    const m = montar(t, { respuesta: release('0.0.6'), ...caso });
    await m.sola();
    assert.deepEqual(m.peticiones, []);
  }
});
