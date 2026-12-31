const vscode = require('vscode');
const fs = require('node:fs/promises');
const path = require('node:path');
const { revisar, explicar, corregir, aplicar, localizar } = require('./motor');
const { preguntarAClaude } = require('./claude');
const { crearTablero } = require('./tablero');
const { diferencias } = require('./diferencias');
const { crearActualizador } = require('./actualizaciones');

const EXTENSIONES = ['.html', '.htm', '.css', '.js', '.mjs'];
const MAX_CARACTERES = 60000;
const leer = (ruta, defecto) => fs.readFile(ruta, 'utf8').catch((e) => {
  if (e.code === 'ENOENT') return defecto;
  throw e;
});

function activate(context) {
  const diagnosticos = vscode.languages.createDiagnosticCollection('adversario');
  const salida = vscode.window.createOutputChannel('Adversario');
  /** @type {Map<string, object>} id -> hallazgo visible */
  const actuales = new Map();
  let ultimoModelo;
  // Último fichero revisable que se ha mirado: con el tablero delante no hay editor activo.
  let ultimaUri;
  let revision = { fase: 'vacio' };
  let revisando = false;
  /** @type {Map<string, import('vscode').CancellationTokenSource>} parches que se están preparando */
  const pidiendo = new Map();
  /** @type {Map<string, string>} id -> por qué no hay parche */
  const sinParche = new Map();
  /** @type {Map<string, {vista: object, cambiados: object[], raiz: string, titulo: string, responder: (r?: {decision: string, motivo?: string}) => void}>} parches a la espera de que decida la persona */
  const porDecidir = new Map();
  // Versiones parcheadas que se enseñan en la vista de diferencias.
  const propuestas = new Map();
  const visor = vscode.workspace.registerTextDocumentContentProvider('adversario-parche', {
    provideTextDocumentContent: (uri) => propuestas.get(uri.path) ?? '',
  });

  const raizDe = (uri) => vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath ?? path.dirname(uri.fsPath);
  const datos = (raiz, fichero) => path.join(raiz, '.adversario', fichero);

  // Las normas y catálogos del repositorio mandan; si no hay, se usan los de la extensión.
  async function conocimiento(raiz, fichero) {
    return (await leer(datos(raiz, fichero), null)) ??
      leer(path.join(context.extensionPath, 'conocimiento', fichero), '');
  }

  async function decisiones(raiz) {
    const texto = await leer(datos(raiz, 'decisiones.jsonl'), '');
    return texto.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
  }

  async function reunirFicheros(uri, raiz) {
    const carpeta = path.dirname(uri.fsPath);
    const nombres = (await fs.readdir(carpeta))
      .filter((n) => EXTENSIONES.includes(path.extname(n).toLowerCase()) && !/\.min\./.test(n))
      .sort((a, b) => (b === path.basename(uri.fsPath)) - (a === path.basename(uri.fsPath)));
    const ficheros = [];
    const omitidos = [];
    let total = 0;
    for (const n of nombres) {
      const ruta = path.join(carpeta, n);
      // Solo el documento real: la vista de un parche tiene la misma ruta con otro esquema.
      const abierto = vscode.workspace.textDocuments.find((d) => d.uri.scheme === 'file' && d.uri.fsPath === ruta);
      const texto = abierto ? abierto.getText() : await fs.readFile(ruta, 'utf8');
      if (total + texto.length > MAX_CARACTERES) { omitidos.push(n); continue; }
      total += texto.length;
      ficheros.push({ nombre: path.relative(raiz, ruta).split(path.sep).join('/'), texto });
    }
    return { ficheros, omitidos };
  }

  const ajustes = () => vscode.workspace.getConfiguration('adversario');

  // Prefiere la ruta de los ajustes, luego el Claude Code de su extensión y, si no está, el del PATH.
  function modeloClaude() {
    const propio = vscode.extensions.getExtension('anthropic.claude-code');
    const exe = process.platform === 'win32' ? 'claude.exe' : 'claude';
    const ruta = ajustes().get('claude.ruta', '') ||
      (propio ? path.join(propio.extensionPath, 'resources', 'native-binary', exe) : exe);
    const modelo = ajustes().get('claude.modelo', 'sonnet');
    return {
      name: `Claude Code (${modelo || 'modelo por defecto'})`,
      preguntar: (prompt, token) => preguntarAClaude({ ruta, modelo, prompt, token }),
    };
  }

  async function elegirModelo() {
    if (ajustes().get('motor', 'copilot') === 'claude-code') return modeloClaude();
    const [modelo] = await vscode.lm.selectChatModels({ vendor: 'copilot' });
    if (!modelo) throw new Error('no encuentro modelos de Copilot. Comprueba que has iniciado sesión.');
    return modelo;
  }

  const nombreMotor = () => (ajustes().get('motor', 'copilot') === 'claude-code' ? modeloClaude().name : 'GitHub Copilot');

  // El icono de la barra lateral lleva al tablero.
  const lateral = vscode.window.createTreeView('adversario.lateral', { treeDataProvider: { getChildren: () => [], getTreeItem: (x) => x } });
  const actualizador = crearActualizador({ context, salida, alCambiar: () => refrescarTablero() });

  const tablero = crearTablero({
    extensionUri: context.extensionUri,
    alPulsar: (m) => {
      if (m?.accion === 'revisar') return vscode.commands.executeCommand('adversario.revisar');
      if (m?.accion === 'motor') return vscode.commands.executeCommand('adversario.elegirMotor');
      // Si falla, el motivo se ve en el propio tablero.
      if (m?.accion === 'actualizar') return actualizador.instalar().catch(() => {});
      if (m?.accion === 'novedades') return actualizador.verNovedades();
      if (m?.accion === 'recargar') return actualizador.recargar();
      if (m?.accion === 'codigo') return conErrores(verCodigo)(m.id);
      if (m?.accion === 'parche') return conErrores(proponerParche)(m.id);
      if (m?.accion === 'cancelar') return pidiendo.get(m.id)?.cancel();
      if (m?.accion === 'aplicar') return porDecidir.get(m.id)?.responder({ decision: 'parche-aplicado' });
      if (m?.accion === 'rechazar') return porDecidir.get(m.id)?.responder({ decision: 'parche-rechazado', motivo: String(m.motivo ?? '').trim() });
      if (m?.accion === 'comparar') return conErrores(compararEnEditor)(m.id);
      if (m?.accion === 'verAplicado') return conErrores(verAplicado)();
      if (m?.accion === 'descartar' && String(m.motivo ?? '').trim()) return conErrores(decidir)(m.id, 'rechazado', String(m.motivo));
      return undefined;
    },
  });

  function refrescarTablero() {
    const actualizacion = actualizador.estado();
    lateral.badge = actualizacion && { value: 1, tooltip: `Hay una versión nueva: ${actualizacion.version}` };
    tablero.actualizar({
      ...revision,
      actualizacion,
      motor: nombreMotor(),
      ocupado: pidiendo.size > 0,
      hallazgos: [...actuales.values()].map((h) => ({
        id: h.id, fichero: h.fichero, linea: h.linea, codigo: h.codigo, severidad: h.severidad, pidiendo: pidiendo.has(h.id), sinParche: sinParche.get(h.id), parche: porDecidir.get(h.id)?.vista,
        titulo: h.explicacion?.titulo ?? h.titulo,
        partes: h.explicacion?.partes ?? [{ nombre: 'Evidencia', texto: h.evidencia }, { nombre: 'Escenario', texto: h.escenario }, { nombre: 'Árbitro', texto: h.arbitro }],
      })),
    });
  }

  const revisable = (uri) => uri?.scheme === 'file' && EXTENSIONES.includes(path.extname(uri.fsPath).toLowerCase());
  const recordar = (editor) => { if (revisable(editor?.document.uri)) ultimaUri = editor.document.uri; };

  async function queRevisar() {
    const activo = vscode.window.activeTextEditor?.document.uri;
    if (activo?.scheme === 'file') return activo;
    if (ultimaUri) return ultimaUri;
    const carpeta = vscode.workspace.workspaceFolders?.[0]?.uri;
    const nombre = carpeta && (await fs.readdir(carpeta.fsPath)).find((n) => EXTENSIONES.includes(path.extname(n).toLowerCase()));
    if (!nombre) throw new Error('abre primero un fichero HTML, CSS o JavaScript.');
    return vscode.Uri.file(path.join(carpeta.fsPath, nombre));
  }

  async function verCodigo(id) {
    const h = actuales.get(id);
    if (!h) return;
    await abrirCodigo(h.raiz, h.fichero, new vscode.Range(h.linea - 1, 0, h.linea - 1, h.codigo.length));
  }

  // El código siempre se abre en otra columna: el tablero no se tapa ni pierde el foco.
  async function abrirCodigo(raiz, fichero, selection) {
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(raiz, fichero)));
    if (revisable(doc.uri)) ultimaUri = doc.uri;
    await vscode.window.showTextDocument(doc, { viewColumn: tablero.otraColumna(), preserveFocus: true, selection });
  }

  async function verAplicado() {
    const { raiz, ficheros = [] } = revision.aplicado ?? {};
    for (const f of ficheros) await abrirCodigo(raiz, f.nombre, new vscode.Range(f.linea - 1, 0, f.linea - 1, 0));
  }

  async function compararEnEditor(id) {
    const p = porDecidir.get(id);
    if (!p) return;
    for (const f of p.cambiados) {
      const original = vscode.Uri.file(path.join(p.raiz, f.nombre));
      const nuevo = original.with({ scheme: 'adversario-parche', query: String(Date.now()) });
      propuestas.set(nuevo.path, f.despues);
      await vscode.commands.executeCommand('vscode.diff', original, nuevo, `Parche: ${p.titulo}`, { preview: false, preserveFocus: true, viewColumn: tablero.otraColumna() });
    }
  }

  const conModelo = (modelo, token) => async (prompt) => {
    if (modelo.preguntar) return modelo.preguntar(prompt, token);
    const r = await modelo.sendRequest([vscode.LanguageModelChatMessage.User(prompt)], {}, token);
    let texto = '';
    for await (const trozo of r.text) texto += trozo;
    return texto;
  };

  async function ejecutar(...args) {
    if (revisando) throw new Error('ya hay una revisión en marcha.');
    revisando = true;
    const anterior = revision;
    try {
      return await revisarCarpeta(...args);
    } catch (e) {
      // Si falla o se cancela, los hallazgos anteriores siguen siendo válidos.
      revision = anterior.fase === 'listo' ? anterior : { fase: 'error', error: e.message };
      refrescarTablero();
      throw e;
    } finally { revisando = false; }
  }

  async function revisarCarpeta(uri, modelo, token, spec = '') {
    const raiz = raizDe(uri);
    const avanzar = (paso) => { revision = { fase: 'revisando', carpeta: path.basename(path.dirname(uri.fsPath)), paso }; refrescarTablero(); };
    avanzar('adversario');
    const { ficheros, omitidos } = await reunirFicheros(uri, raiz);
    if (!ficheros.length) throw new Error('no hay HTML, CSS o JavaScript que revisar en esta carpeta, o son demasiado grandes.');
    const preguntar = conModelo(modelo, token);
    ultimoModelo = modelo;
    const resultado = await revisar({
      ficheros, spec, preguntar, alAvanzar: avanzar,
      catalogo: await conocimiento(raiz, 'catalogo-front.md'),
      normas: await conocimiento(raiz, 'normas-de-la-casa.md'),
      deuda: JSON.parse(await leer(datos(raiz, 'deuda-conocida.json'), '[]')),
      rechazados: (await decisiones(raiz)).filter((d) => d.decision === 'rechazado').map((d) => d.huella),
      sugerencias: vscode.workspace.getConfiguration('adversario').get('sugerencias', false),
    });
    if (resultado.hallazgos.length) avanzar('redactor');
    const erroresTexto = vscode.workspace.getConfiguration('adversario').get('explicaciones', true)
      ? await explicar({
        ficheros, preguntar, hallazgos: resultado.hallazgos,
        plantilla: await conocimiento(raiz, 'plantilla-explicacion.md'),
        normas: await conocimiento(raiz, 'normas-de-la-casa.md'),
      }) : [];
    actuales.clear();
    sinParche.clear();
    for (const p of porDecidir.values()) p.responder();
    for (const h of resultado.hallazgos) actuales.set(h.id, { ...h, raiz });
    revision = {
      fase: 'listo', revision: Date.now(), atendidos: 0, omitidos,
      carpeta: path.basename(path.dirname(uri.fsPath)), ficheros: ficheros.map((f) => f.nombre), descartados: resultado.descartados.length,
      hora: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }),
    };
    pintar();
    salida.clear();
    salida.appendLine(`Modelo: ${modelo.name}. Ficheros: ${ficheros.map((f) => f.nombre).join(', ')}`);
    if (omitidos.length) salida.appendLine(`Omitidos por tamaño: ${omitidos.join(', ')}`);
    salida.appendLine(`Hallazgos: ${resultado.hallazgos.length}. Descartados: ${resultado.descartados.length}.`);
    for (const x of erroresTexto) salida.appendLine(`Redactor: ${x}`);
    for (const d of resultado.descartados) salida.appendLine(`- ${d.fichero}:${d.linea} ${d.titulo ?? ''} -> ${d.motivo}`);
    return { ...resultado, omitidos };
  }

  const textoDe = (h) => (h.explicacion
    ? [h.explicacion.titulo, ...h.explicacion.partes.map((p) => `${p.nombre}: ${p.texto}`)].join('\n\n')
    : `${h.titulo}\nEvidencia: ${h.evidencia}\nEscenario: ${h.escenario}\nÁrbitro: ${h.arbitro}`);

  function pintar() {
    diagnosticos.clear();
    const porFichero = new Map();
    for (const h of actuales.values()) {
      const ruta = path.join(h.raiz, h.fichero);
      const d = new vscode.Diagnostic(
        new vscode.Range(h.linea - 1, 0, h.linea - 1, 1000),
        textoDe(h),
        h.nivel === 'sugerencia' ? vscode.DiagnosticSeverity.Information
          : h.severidad === 'alta' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning);
      d.source = 'adversario';
      d.code = h.id;
      porFichero.set(ruta, [...(porFichero.get(ruta) ?? []), d]);
    }
    for (const [ruta, lista] of porFichero) diagnosticos.set(vscode.Uri.file(ruta), lista);
    refrescarTablero();
  }

  async function decidir(id, decision, escrito) {
    const h = actuales.get(id);
    if (!h) return;
    const motivo = escrito ?? await vscode.window.showInputBox({
      prompt: decision === 'rechazado' ? '¿Por qué no es un problema?' : 'Comentario (opcional)',
      validateInput: (v) => (decision === 'rechazado' && !v.trim() ? 'Indica el motivo' : undefined),
    });
    if (motivo === undefined) return;
    await registrar(h, { decision, motivo });
    if (actuales.get(id) !== h) return;
    actuales.delete(id);
    revision.atendidos++;
    pintar();
  }

  async function registrar({ raiz, ...hallazgo }, extra) {
    await fs.mkdir(path.join(raiz, '.adversario'), { recursive: true });
    await fs.appendFile(datos(raiz, 'decisiones.jsonl'),
      `${JSON.stringify({ ...hallazgo, fecha: new Date().toISOString(), ...extra })}\n`);
  }

  async function proponerParche(id) {
    const h = actuales.get(id);
    if (!h || !ultimoModelo) return;
    if (revisando || pidiendo.size) throw new Error('espera a que termine la tarea en marcha.');
    const uri = vscode.Uri.file(path.join(h.raiz, h.fichero));
    const { ficheros } = await reunirFicheros(uri, h.raiz);
    const normas = await conocimiento(h.raiz, 'normas-de-la-casa.md');
    porDecidir.get(id)?.responder();
    // Todo pasa en la ficha: el progreso, las diferencias y la decisión.
    tablero.abrir({ alLado: true });
    const cancelacion = new vscode.CancellationTokenSource();
    pidiendo.set(id, cancelacion);
    sinParche.delete(id);
    refrescarTablero();
    let r;
    try {
      r = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: 'Adversario: preparando el parche' },
        () => corregir({ ficheros, hallazgo: h, normas, preguntar: conModelo(ultimoModelo, cancelacion.token) }));
    } catch (e) {
      if (!cancelacion.token.isCancellationRequested) sinParche.set(id, e.message);
    } finally {
      pidiendo.delete(id);
      refrescarTablero();
    }
    const cancelado = cancelacion.token.isCancellationRequested;
    cancelacion.dispose();
    if (!r || cancelado) return;
    if (r.estado !== 'propuesto') {
      const ultimo = r.fallidos.at(-1)?.problemas.join(' ');
      sinParche.set(id, `${r.motivo}${ultimo ? ` Última pega: ${ultimo}` : ''}`);
      refrescarTablero();
      salida.appendLine(`Sin parche para "${h.titulo}": ${r.motivo}`);
      for (const f of r.fallidos) salida.appendLine(`- Intento rechazado: ${f.problemas.join(' / ')}`);
      return;
    }
    const cambiados = aplicar(ficheros, r.ediciones)
      .map((f, i) => ({ nombre: f.nombre, antes: ficheros[i].texto, despues: f.texto }))
      .filter((f) => f.antes !== f.despues);
    const respuesta = await new Promise((responder) => {
      porDecidir.set(id, {
        responder, cambiados, raiz: h.raiz, titulo: h.titulo,
        vista: {
          explicacion: r.ediciones.map((x) => x.explicacion ?? '').join(' ').trim(),
          ficheros: cambiados.map((f) => ({ nombre: f.nombre, bloques: diferencias(f.antes, f.despues) })),
        },
      });
      refrescarTablero();
    });
    porDecidir.delete(id);
    refrescarTablero();
    await cerrarComparacion(h.raiz, cambiados);
    if (!respuesta) return;
    if (respuesta.decision === 'parche-rechazado') {
      await registrar(h, { ...respuesta, ediciones: r.ediciones });
      return;
    }
    try {
      await aplicarParche(h, uri, r.ediciones);
    } catch (e) {
      sinParche.set(id, `No se ha podido aplicar. ${e.message} Pídelo otra vez.`);
      refrescarTablero();
    }
  }

  // Una vez decidido, la comparación abierta en el editor ya no vale.
  async function cerrarComparacion(raiz, cambiados) {
    const rutas = cambiados.map((f) => vscode.Uri.file(path.join(raiz, f.nombre)).path);
    const viejas = vscode.window.tabGroups.all.flatMap((g) => g.tabs)
      .filter(({ input }) => input?.modified?.scheme === 'adversario-parche' && rutas.includes(input.modified.path));
    if (viejas.length) await vscode.window.tabGroups.close(viejas, true);
  }

  async function aplicarParche(h, uri, ediciones) {
    // Se aplica sobre el texto de ahora: si lo has tocado mientras tanto y no encaja, falla sin cambiar nada.
    const { ficheros: ahora } = await reunirFicheros(uri, h.raiz);
    const finales = aplicar(ahora, ediciones);
    const cambio = new vscode.WorkspaceEdit();
    const tocados = [];
    for (const [i, f] of finales.entries()) {
      if (f.texto === ahora[i].texto) continue;
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(h.raiz, f.nombre)));
      cambio.replace(doc.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), f.texto);
      tocados.push({ nombre: f.nombre, linea: diferencias(ahora[i].texto, f.texto)[0]?.find((x) => x.signo !== ' ')?.linea ?? 1 });
    }
    if (!(await vscode.workspace.applyEdit(cambio))) throw new Error('VS Code no ha dejado cambiar el fichero.');
    await registrar(h, { decision: 'parche-aplicado', motivo: '', ediciones });
    actuales.delete(h.id);
    revision.atendidos++;
    revision.aplicado = { raiz: h.raiz, ficheros: tocados };
    for (const [k, otro] of actuales) {
      const linea = localizar(otro, finales);
      if (linea) { otro.linea = linea; continue; }
      actuales.delete(k);
      porDecidir.get(k)?.responder();
    }
    pintar();
  }

  const conErrores = (fn) => async (...args) => {
    try { await fn(...args); } catch (e) { vscode.window.showErrorMessage(`Adversario: ${e.message}`); }
  };

  const participante = vscode.chat.createChatParticipant('adversario.chat', async (peticion, _ctx, respuesta, token) => {
    const uri = vscode.window.activeTextEditor?.document.uri;
    if (!uri) { respuesta.markdown('Abre primero un fichero HTML, CSS o JavaScript.'); return; }
    respuesta.progress('El adversario busca y el árbitro filtra...');
    const { hallazgos, descartados, omitidos } = await ejecutar(uri, ajustes().get('motor', 'copilot') === 'claude-code' ? modeloClaude() : peticion.model, token, peticion.prompt);
    respuesta.markdown(`**${hallazgos.length} hallazgos**, ${descartados.length} descartados.\n\n`);
    for (const h of hallazgos) {
      respuesta.markdown(`\n\n---\n\n**Gravedad ${h.severidad}**, ${h.fichero}, línea ${h.linea}\n\n${textoDe(h)}\n`);
    }
    if (omitidos.length) respuesta.markdown(`\nSin revisar por tamaño: ${omitidos.join(', ')}.`);
  });

  recordar(vscode.window.activeTextEditor);
  refrescarTablero();
  actualizador.iniciar();

  context.subscriptions.push(
    diagnosticos, salida, participante, visor, tablero, lateral, actualizador,
    lateral.onDidChangeVisibility((e) => { if (e.visible) tablero.abrir(); }),
    vscode.window.onDidChangeActiveTextEditor(recordar),
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('adversario')) refrescarTablero(); }),
    vscode.commands.registerCommand('adversario.abrirTablero', () => tablero.abrir()),
    vscode.commands.registerCommand('adversario.buscarActualizaciones', conErrores(actualizador.buscar)),
    vscode.commands.registerCommand('adversario.parche', conErrores(proponerParche)),
    vscode.commands.registerCommand('adversario.revisar', conErrores(async () => {
      if (revisando || pidiendo.size) throw new Error('espera a que termine la tarea en marcha.');
      const uri = await queRevisar();
      const modelo = await elegirModelo();
      tablero.abrir({ alLado: true });
      const r = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `Adversario revisando con ${modelo.name}`, cancellable: true },
        (_p, token) => ejecutar(uri, modelo, token));
      const extra = r.omitidos.length ? ` Sin revisar por tamaño: ${r.omitidos.join(', ')}.` : '';
      vscode.window.showInformationMessage(`Adversario: ${r.hallazgos.length} hallazgos, ${r.descartados.length} descartados.${extra}`);
    })),
    vscode.commands.registerCommand('adversario.elegirMotor', conErrores(async () => {
      const elegido = await vscode.window.showQuickPick([
        { label: 'GitHub Copilot', motor: 'copilot' },
        { label: 'Claude Code', motor: 'claude-code', description: 'Usa tu sesión de Claude Code' },
      ], { placeHolder: '¿Qué motor hace las revisiones?' });
      if (elegido) await ajustes().update('motor', elegido.motor, vscode.ConfigurationTarget.Global);
    })),
    vscode.commands.registerCommand('adversario.decidir', conErrores(decidir)),
    vscode.commands.registerCommand('adversario.guardarDeuda', conErrores(async () => {
      const [primero] = actuales.values();
      if (!primero) throw new Error('no hay hallazgos que guardar.');
      const ruta = datos(primero.raiz, 'deuda-conocida.json');
      const previa = JSON.parse(await leer(ruta, '[]'));
      await fs.mkdir(path.dirname(ruta), { recursive: true });
      await fs.writeFile(ruta, JSON.stringify([...new Set([...previa, ...[...actuales.values()].map((h) => h.huella)])], null, 2));
      actuales.clear();
      pintar();
    })),
    vscode.languages.registerCodeActionsProvider({ scheme: 'file' }, {
      provideCodeActions: (_doc, _rango, ctx) => ctx.diagnostics
        .filter((d) => d.source === 'adversario')
        .flatMap((d) => [['Proponer parche', null], ['Aceptar hallazgo', 'aceptado'], ['Descartar hallazgo, con motivo', 'rechazado']].map(([titulo, decision]) => {
          const a = new vscode.CodeAction(`Adversario: ${titulo}`, vscode.CodeActionKind.QuickFix);
          a.diagnostics = [d];
          a.command = decision
            ? { command: 'adversario.decidir', title: titulo, arguments: [d.code, decision] }
            : { command: 'adversario.parche', title: titulo, arguments: [d.code] };
          return a;
        })),
    }, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
  );
}

module.exports = { activate, deactivate() {} };
