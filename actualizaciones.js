// Busca releases nuevas en GitHub y las instala. VS Code solo actualiza por su cuenta lo que viene de su Marketplace.
const vscode = require('vscode');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');

const CADA = 6 * 60 * 60 * 1000;
const CLAVE = 'actualizaciones';

const partes = (v) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v ?? '')?.slice(1).map(Number);

function esPosterior(a, b) {
  const [x, y] = [partes(a), partes(b)];
  if (!x || !y) return false;
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

async function pedir(url, { espera, ...opciones }) {
  try {
    return await fetch(url, { ...opciones, signal: AbortSignal.timeout(espera) });
  } catch (e) {
    throw new Error(`no se ha podido conectar con GitHub (${e.cause?.code ?? e.message}).`);
  }
}

/** Última release publicada que trae instalable, o undefined si no hay ninguna. */
async function ultimaRelease(repo) {
  const r = await pedir(`https://api.github.com/repos/${repo}/releases/latest`, {
    espera: 15000, headers: { accept: 'application/vnd.github+json', 'user-agent': 'adversario-vscode' },
  });
  // GitHub contesta lo mismo si no hay releases que si el repositorio es privado.
  if (r.status === 404) return undefined;
  if (r.status === 403 || r.status === 429) throw new Error('GitHub no admite más consultas por ahora. Prueba dentro de una hora.');
  if (!r.ok) throw new Error(`GitHub ha contestado con el error ${r.status}.`);
  const { tag_name: etiqueta, html_url: pagina, assets = [] } = await r.json();
  const vsix = assets.find((a) => a.name.endsWith('.vsix'));
  if (!partes(etiqueta) || !vsix) return undefined;
  return { version: partes(etiqueta).join('.'), pagina, descarga: vsix.browser_download_url, huella: vsix.digest };
}

async function descargar({ descarga, huella, version }, carpeta) {
  const r = await pedir(descarga, { espera: 120000 });
  if (!r.ok) throw new Error(`la descarga ha fallado con el error ${r.status}.`);
  const datos = Buffer.from(await r.arrayBuffer());
  if (huella && huella !== `sha256:${createHash('sha256').update(datos).digest('hex')}`) {
    throw new Error('el fichero descargado no coincide con el publicado.');
  }
  await fs.mkdir(carpeta, { recursive: true });
  const ruta = path.join(carpeta, `adversario-${version}.vsix`);
  await fs.writeFile(ruta, datos);
  return ruta;
}

function crearActualizador({ context, salida, alCambiar }) {
  const { version: actual, repository } = context.extension.packageJSON;
  const repo = /github\.com\/([^/]+\/[^/.]+)/.exec(repository.url)[1];
  // Se guarda entre sesiones: { consultado, avisada, nueva }.
  let memoria = context.globalState.get(CLAVE, {});
  let fase = 'disponible';
  let error;
  let reloj;

  const recordar = async (cambios) => {
    memoria = { ...memoria, ...cambios };
    await context.globalState.update(CLAVE, memoria);
  };
  const nueva = () => (esPosterior(memoria.nueva?.version, actual) ? memoria.nueva : undefined);
  const verNovedades = () => nueva() && vscode.env.openExternal(vscode.Uri.parse(nueva().pagina));
  const recargar = () => vscode.commands.executeCommand('workbench.action.reloadWindow');

  async function instalar() {
    const release = nueva();
    if (!release || fase !== 'disponible') return;
    fase = 'instalando';
    error = undefined;
    alCambiar();
    let ruta;
    try {
      ruta = await descargar(release, context.globalStorageUri.fsPath);
      await vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(ruta));
      fase = 'instalada';
    } catch (e) {
      fase = 'disponible';
      error = e.message;
      salida.appendLine(`Actualización a ${release.version}: ${e.message}`);
      throw new Error(`no se ha podido actualizar: ${e.message}`);
    } finally {
      if (ruta) await fs.rm(ruta, { force: true }).catch(() => {});
      alCambiar();
    }
  }

  async function ofrecer() {
    const { version } = nueva();
    if (fase === 'disponible') {
      const elegido = await vscode.window.showInformationMessage(
        `Hay una versión nueva de Adversario: ${version}. Tienes la ${actual}.`, 'Actualizar', 'Ver novedades');
      if (elegido === 'Ver novedades') return verNovedades();
      if (elegido !== 'Actualizar') return undefined;
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `Actualizando Adversario a la ${version}` }, instalar);
    }
    if (fase !== 'instalada') return undefined;
    const elegido = await vscode.window.showInformationMessage(
      `Adversario ${version} está instalada. Recarga la ventana para usarla; la revisión que tengas en el tablero se cerrará.`, 'Recargar ahora');
    return elegido && recargar();
  }

  async function consultar() {
    // Se apunta antes de preguntar, para que un fallo tampoco se repita en cada ventana.
    await recordar({ consultado: Date.now() });
    const release = await ultimaRelease(repo);
    if (fase === 'disponible') await recordar({ nueva: release });
    alCambiar();
    return release;
  }

  async function buscar() {
    const release = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Window, title: 'Adversario: buscando actualizaciones' }, consultar);
    if (nueva()) return ofrecer();
    return vscode.window.showInformationMessage(release
      ? `Adversario está al día: tienes la versión ${actual}.`
      : `Adversario: no hay ninguna versión publicada en github.com/${repo}, o no es accesible.`);
  }

  // Sola, avisa una vez por versión; después queda en el tablero y en el icono de la barra lateral.
  async function revisarSola() {
    try {
      if (!vscode.workspace.getConfiguration('adversario').get('buscarActualizaciones', true)) return;
      if (Date.now() - (memoria.consultado ?? 0) >= CADA) await consultar();
      const version = nueva()?.version;
      if (!version || memoria.avisada === version || fase !== 'disponible') return;
      await recordar({ avisada: version });
      await ofrecer();
    } catch (e) { salida.appendLine(`Actualizaciones: ${e.message}`); }
  }

  return {
    buscar, instalar, recargar, verNovedades,
    estado: () => nueva() && { version: nueva().version, actual, fase, error },
    iniciar() {
      // Con F5 se ejecuta el código del repositorio: no tiene sentido ofrecer releases.
      if (context.extensionMode === vscode.ExtensionMode.Development) return;
      revisarSola();
      reloj = setInterval(revisarSola, CADA);
    },
    dispose() { clearInterval(reloj); },
  };
}

module.exports = { crearActualizador, esPosterior };
