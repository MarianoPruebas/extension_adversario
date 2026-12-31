const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { revisar, explicar, corregir, aplicar, localizar } = require('../motor');

const ficheros = [{ nombre: 'a.js', texto: 'uno\ndos\ntres' }];
const h = (x) => ({ fichero: 'a.js', linea: 1, tipo: 'logica', nivel: 'obligatorio', severidad: 'media', titulo: 't', evidencia: 'e', escenario: 's', ...x });
const modelo = (...r) => { const p = []; const f = async (x) => { p.push(x); return r.shift(); }; f.prompts = p; return f; };

test('filtra, ordena y no enseña las normas al adversario', async () => {
  const preguntar = modelo(
    '```json\n' + JSON.stringify([h({}), h({ linea: 2, severidad: 'baja' }), h({ linea: 3 }), h({ linea: 99 }), h({ linea: 2, tipo: 'x', escenario: '' })]) + '\n```',
    JSON.stringify([{ id: 'H1', veredicto: 'descartado', motivo: 'norma' }, { id: 'H2', veredicto: 'valido', severidad: 'alta', motivo: 'ok' }]));
  const r = await revisar({ ficheros, catalogo: 'CAT', normas: 'NORMA-X', preguntar });
  assert.deepEqual(r.hallazgos.map((x) => x.id), ['H2', 'H3']);
  assert.equal(r.descartados.length, 3);
  assert.ok(!preguntar.prompts[0].includes('NORMA-X'));
  assert.ok(preguntar.prompts[1].includes('NORMA-X'));
});

test('lo rechazado no vuelve aunque la línea se mueva, y reintenta si no hay JSON', async () => {
  const uno = await revisar({ ficheros, catalogo: '', preguntar: modelo('perdona', JSON.stringify([h({})]), '[]') });
  const rechazados = [uno.hallazgos[0].huella];
  const dos = await revisar({ ficheros: [{ nombre: 'a.js', texto: 'nueva\n  uno' }], catalogo: '', rechazados, preguntar: modelo(JSON.stringify([h({ linea: 2 })])) });
  assert.equal(dos.hallazgos.length, 0);
});

test('no confunde dos fallos distintos de la misma línea y tipo', async () => {
  const r = await revisar({ ficheros, catalogo: '', preguntar: modelo(JSON.stringify([h({ titulo: 'uno' }), h({ titulo: 'otro' }), h({ titulo: 'uno' })]), '[]') });
  assert.deepEqual(r.hallazgos.map((x) => x.titulo), ['uno', 'otro']);
});

test('la extensión revisa el ejemplo y registra un descarte', async () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'adv-'));
  fs.cpSync(path.join(__dirname, '../ejemplo'), raiz, { recursive: true });
  const cmds = {}; const pintados = new Map(); const errores = []; const prompts = []; const diffs = []; const avisos = []; const pestanas = []; const abiertos = [];
  let proveedor; let pulsar; let alPreguntar; const estados = []; const vistos = [];
  const TEXTO = '[{"id":"H1","titulo":"T","se_ve":"VE","por_que":"b","importa":"c","arreglo":"d"}]';
  const resp = [
    JSON.stringify([h({ fichero: 'app.js', linea: 20, tipo: 'integracion' })]), '[{"id":"H1","veredicto":"valido","severidad":"alta","motivo":"ok"}]', TEXTO,
    JSON.stringify([h({ fichero: 'app.js', linea: 20, tipo: 'integracion' })]),
    JSON.stringify([h({ fichero: 'app.js', linea: 20, tipo: 'logica' }), h({ fichero: 'app.js', linea: 22 })]), '[]', TEXTO,
    JSON.stringify([{ fichero: 'app.js', buscar: "('mensajes')", reemplazar: "(\n    'mensaje')", explicacion: 'x' }]), '[{"arreglado":true,"problemas":[]}]'];
  const vscode = {
    languages: {
      createDiagnosticCollection: () => ({ clear: () => pintados.clear(), set: (u, l) => pintados.set(u.fsPath, l) }),
      registerCodeActionsProvider: (_s, p) => { proveedor = p; } },
    ExtensionMode: { Development: 2 }, ViewColumn: { Active: -1, Beside: -2, One: 1, Two: 2 },
    CancellationTokenSource: class { token = { isCancellationRequested: false }; cancel() { this.token.isCancellationRequested = true; } dispose() {} },
    window: {
      tabGroups: { all: [{ tabs: pestanas }], close: async (l) => { for (const t of l) pestanas.splice(pestanas.indexOf(t), 1); } },
      onDidChangeActiveTextEditor: () => ({}), createTreeView: () => ({ onDidChangeVisibility: () => ({}) }), showTextDocument: async (d, o) => { vistos.push([d.uri.fsPath, o]); },
      createWebviewPanel: () => ({ viewColumn: 1, reveal() {}, dispose() {}, onDidDispose() {}, webview: { cspSource: 'x', asWebviewUri: (u) => u, postMessage: (m) => { estados.push(m); }, onDidReceiveMessage: (f) => { pulsar = f; } } }),
      createOutputChannel: () => ({ clear() {}, appendLine() {} }), activeTextEditor: { document: { uri: { scheme: 'file', fsPath: path.join(raiz, 'app.js') } } },
      withProgress: (_o, f) => f(null, {}), showInformationMessage: async (m) => { avisos.push(m); }, showWarningMessage: (m) => errores.push(m), showErrorMessage: (m) => errores.push(m), showInputBox: async () => 'motivo' },
    workspace: { onDidChangeConfiguration: () => ({}), getWorkspaceFolder: () => ({ uri: { fsPath: raiz } }), textDocuments: abiertos, registerTextDocumentContentProvider: () => ({}),
      openTextDocument: async (uri) => ({ uri, positionAt: (n) => n, getText: () => fs.readFileSync(uri.fsPath, 'utf8') }),
      applyEdit: async (ed) => { for (const [u, t] of ed.l) fs.writeFileSync(u.fsPath, t); return true; }, getConfiguration: () => ({ get: (_k, d) => d }) }, extensions: { getExtension: () => undefined },
    chat: { createChatParticipant: () => ({}) }, commands: { registerCommand: (n, f) => { cmds[n] = f; }, executeCommand: async (n, ...a) => { diffs.push([n, a.at(-1)]); } },
    lm: { selectChatModels: async () => [{ name: 'simulado', sendRequest: async (m) => { prompts.push(m[0]); alPreguntar?.(); return { text: (async function* () { yield resp.shift(); })() }; } }] },
    LanguageModelChatMessage: { User: (t) => t }, Uri: { joinPath: (u, ...p) => ({ path: [u.path, ...p].join('/') }), file: (p) => ({ fsPath: p, path: p, scheme: 'file', with: () => ({ path: p }) }) },
    WorkspaceEdit: class { l = []; replace(u, _r, t) { this.l.push([u, t]); } },
    Range: class {}, Diagnostic: class { constructor(r, m, s) { this.message = m; this.severity = s; } },
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2 }, CodeAction: class { constructor(t) { this.title = t; } },
    CodeActionKind: { QuickFix: 'q' }, ProgressLocation: { Notification: 15, Window: 10 } };
  const original = Module._load;
  Module._load = (n, ...a) => (n === 'vscode' ? vscode : original(n, ...a));
  try { require('../extension').activate({ extensionPath: path.join(__dirname, '..'), extensionUri: { path: '/ext' }, subscriptions: [], extensionMode: 2, extension: { packageJSON: require('../package.json') }, globalState: { get: (_k, d) => d } }); } finally { Module._load = original; }

  await cmds['adversario.revisar']();
  assert.deepEqual(errores, []);
  assert.ok(prompts[0].includes('index.html') && prompts[0].includes('estilos.css') && !prompts[0].includes('a propósito'));
  const [d] = pintados.get(path.join(raiz, 'app.js'));
  assert.match(d.message, /Qué se ve: VE/);
  assert.deepEqual([...new Set(estados.map((e) => e.paso ?? e.fase))], ['adversario', 'arbitro', 'redactor', 'listo']);
  assert.equal(estados.at(-1).hallazgos[0].partes[0].texto, 'VE');
  await pulsar({ accion: 'codigo', id: 'H1' });
  assert.equal(vistos[0][0], path.join(raiz, 'app.js'));
  assert.equal(vistos[0][1].viewColumn, 2, 'el código no tapa el tablero');
  await pulsar({ accion: 'descartar', id: 'H1', motivo: ' ' });
  assert.equal(pintados.size, 1);
  const acciones = proveedor.provideCodeActions(null, null, { diagnostics: [d] });
  await cmds['adversario.decidir'](...acciones[2].command.arguments);
  assert.equal(pintados.size, 0);
  assert.match(fs.readFileSync(path.join(raiz, '.adversario/decisiones.jsonl'), 'utf8'), /"decision":"rechazado"/);
  await cmds['adversario.revisar']();
  assert.equal(pintados.size, 0);
  assert.deepEqual(errores, []);

  // Corrector: propone, enseña las diferencias, aplica al aceptar y recoloca el otro hallazgo.
  await cmds['adversario.revisar']();
  const ds = pintados.get(path.join(raiz, 'app.js'));
  assert.equal(ds.length, 2);
  const avisosAntes = avisos.length;
  const pedir = async () => {
    const fin = pulsar({ accion: 'parche', id: ds[0].code });
    while (!estados.at(-1).hallazgos.some((x) => x.parche)) await new Promise((r) => setTimeout(r, 1));
    return { fin };
  };
  const PARCHE = resp.slice();
  // Cancelar mientras se prepara no deja ni parche ni error.
  alPreguntar = () => pulsar({ accion: 'cancelar', id: ds[0].code });
  await pulsar({ accion: 'parche', id: ds[0].code });
  alPreguntar = undefined;
  assert.ok(!estados.at(-1).ocupado && !estados.at(-1).hallazgos.some((x) => x.parche || x.sinParche));
  // Rechazar guarda el motivo escrito en la ficha y el fallo sigue ahí.
  resp.splice(0, resp.length, ...PARCHE);
  const rechazo = await pedir();
  pulsar({ accion: 'rechazar', id: ds[0].code, motivo: 'no me gusta' });
  await rechazo.fin;
  assert.match(fs.readFileSync(path.join(raiz, '.adversario/decisiones.jsonl'), 'utf8'), /"decision":"parche-rechazado","motivo":"no me gusta"/);
  assert.equal(estados.at(-1).hallazgos.length, 2);
  // La vista de un parche tiene la misma ruta: no debe pasar por el fichero real.
  abiertos.push({ uri: { scheme: 'adversario-parche', fsPath: path.join(raiz, 'app.js') }, getText: () => 'propuesta vieja' });
  resp.push(...PARCHE);
  const { fin: enCurso } = await pedir();
  const [cambio] = estados.at(-1).hallazgos.find((x) => x.parche).parche.ficheros;
  assert.equal(cambio.nombre, 'app.js');
  assert.deepEqual(cambio.bloques[0].filter((f) => f.signo !== ' ').map((f) => f.signo + f.linea), ['-20', '+20', '+21']);
  assert.deepEqual(diffs, [], 'no abre el editor por su cuenta');
  await pulsar({ accion: 'comparar', id: ds[0].code });
  const ajena = { input: { modified: { scheme: 'file', path: path.join(raiz, 'app.js') } } };
  pestanas.push({ input: { modified: { scheme: 'adversario-parche', path: path.join(raiz, 'app.js') } } }, ajena, {});
  assert.match(fs.readFileSync(path.join(raiz, 'app.js'), 'utf8'), /'mensajes'/);
  pulsar({ accion: 'aplicar', id: ds[0].code });
  await enCurso;
  assert.equal(estados.at(-1).atendidos, 1);
  assert.equal(estados.at(-1).ocupado, false);
  assert.deepEqual(errores, []);
  assert.deepEqual(diffs.map(([n, o]) => [n, o.viewColumn]), [['vscode.diff', 2]]);
  assert.deepEqual(pestanas, [ajena, {}], 'cierra solo la comparación del parche');
  assert.equal(avisos.length, avisosAntes, 'decidir no usa avisos emergentes');
  assert.deepEqual(estados.at(-1).aplicado.ficheros, [{ nombre: 'app.js', linea: 20 }]);
  await pulsar({ accion: 'verAplicado' });
  assert.equal(vistos.length, 2);
  assert.match(fs.readFileSync(path.join(raiz, 'app.js'), 'utf8'), /\(\n {4}'mensaje'\)/);
  assert.equal(pintados.get(path.join(raiz, 'app.js')).length, 1);
  assert.match(fs.readFileSync(path.join(raiz, '.adversario/decisiones.jsonl'), 'utf8'), /"decision":"parche-aplicado"/);
});

test('corrector: reintenta con los motivos, se rinde al límite y no toca el original', async () => {
  const hallazgo = { ...h({ linea: 2 }), codigo: 'dos' };
  const ed = (reemplazar, buscar = 'dos') => JSON.stringify([{ fichero: 'a.js', buscar, reemplazar }]);
  const mal = '[{"arreglado":false,"problemas":["rompe X"]}]'; const bien = '[{"arreglado":true,"problemas":[]}]';
  const m = modelo(ed('x', 'no existe'), ed('DOS'), mal, ed('dos!'), bien);
  const r = await corregir({ ficheros, hallazgo, preguntar: m });
  assert.equal(r.estado, 'propuesto'); assert.equal(r.intentos, 3);
  assert.ok(m.prompts[3].includes('rompe X'));
  assert.equal(aplicar(ficheros, r.ediciones)[0].texto, 'uno\ndos!\ntres');
  assert.equal(ficheros[0].texto, 'uno\ndos\ntres');
  const r2 = await corregir({ ficheros, hallazgo, preguntar: modelo(ed('a'), mal, ed('b'), mal, ed('c'), mal) });
  assert.equal(r2.estado, 'humano'); assert.equal(r2.fallidos.length, 3);
  assert.equal((await corregir({ ficheros, hallazgo, preguntar: modelo(ed('z\n'.repeat(40))+'', '[]') })).estado, 'humano');
  assert.equal((await corregir({ ficheros, hallazgo: { ...hallazgo, codigo: 'ya no' }, preguntar: modelo() })).intentos, 0);
});

test('diferencias: separa los cambios lejanos y enseña solo su contexto', () => {
  const { diferencias } = require('../diferencias');
  const a = Array.from({ length: 30 }, (_, i) => `l${i + 1}`);
  const b = a.toSpliced(24, 1).toSpliced(4, 1, 'A', 'B');
  const r = diferencias(a.join('\r\n'), b.join('\n')).map((x) => x.map((f) => `${f.signo}${f.linea}${f.texto}`));
  assert.deepEqual(r, [[' 3l3', ' 4l4', '-5l5', '+5A', '+6B', ' 7l6', ' 8l7'], [' 24l23', ' 25l24', '-25l25', ' 26l26', ' 27l27']]);
  assert.deepEqual(diferencias('x', 'x'), []);
});

test('aplicar respeta CRLF, exige una sola coincidencia y no interpreta $&', () => {
  const f = [{ nombre: 'a.js', texto: 'a\r\nb\r\nb' }];
  assert.equal(aplicar(f, [{ fichero: 'a.js', buscar: 'a\nb', reemplazar: '$&\nc' }])[0].texto, '$&\r\nc\r\nb');
  assert.throws(() => aplicar(f, [{ fichero: 'a.js', buscar: 'b', reemplazar: '' }]), /varias veces/);
  assert.equal(localizar({ fichero: 'a.js', linea: 1, codigo: 'b' }, f), 2);
});

test('redactor: por lotes, y si un lote falla los hallazgos se conservan', async () => {
  const hs = Array.from({ length: 7 }, (_, i) => ({ ...h({}), id: `H${i + 1}` }));
  const t = (id) => ({ id, titulo: 'x', se_ve: 'a', por_que: 'b', importa: 'c', arreglo: 'd' });
  const m = modelo(JSON.stringify([t('H1'), { ...t('H2'), importa: '' }, t('H3'), t('H4'), t('H5')]), 'nada', 'nada');
  const errores = await explicar({ ficheros, hallazgos: hs, plantilla: 'PLANTILLA-X', preguntar: m });
  assert.deepEqual(hs.map((x) => !!x.explicacion), [true, false, true, true, true, false, false]);
  assert.equal(errores.length, 2);
  assert.ok(m.prompts[0].includes('PLANTILLA-X'));
});

test('claude: manda el prompt por la entrada, sin herramientas, y explica los fallos', async () => {
  const { EventEmitter } = require('node:events');
  const { PassThrough } = require('node:stream');
  const { preguntarAClaude } = require('../claude');
  const llamadas = [];
  const falso = (salida, codigo) => (ruta, args) => {
    const p = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => p.emit('close', null) });
    let entrada = '';
    p.stdin.on('data', (t) => { entrada += t; }).on('end', () => { llamadas.push({ args, entrada }); p.stdout.end(salida); setImmediate(() => p.emit('close', codigo)); });
    return p;
  };
  assert.equal(await preguntarAClaude({ ruta: 'x', modelo: 'sonnet', prompt: 'ñ', lanzar: falso('{"is_error":false,"result":"[]"}', 0) }), '[]');
  assert.equal(llamadas[0].entrada, 'ñ');
  assert.equal(llamadas[0].args[llamadas[0].args.indexOf('--tools') + 1], '');
  assert.deepEqual(llamadas[0].args.slice(-2), ['--model', 'sonnet']);
  await assert.rejects(preguntarAClaude({ ruta: 'x', prompt: 'p', lanzar: falso('{"is_error":true,"result":"límite alcanzado"}', 1) }), (e) => /límite alcanzado/.test(e.message) && e.code === 'CLAUDE');
  await assert.rejects(preguntarAClaude({ ruta: 'no-existe-adversario', prompt: 'p' }), /no encuentro Claude Code/);
  let cancelar;
  const token = { onCancellationRequested: (f) => { cancelar = f; return { dispose() {} }; } };
  const pendiente = preguntarAClaude({ ruta: 'x', prompt: 'p', token, lanzar: () => Object.assign(falso('', 0)()) });
  cancelar();
  await assert.rejects(pendiente, /cancelada/);
});
