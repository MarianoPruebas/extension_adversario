// Pestaña del tablero. Solo pinta el estado que recibe y avisa de lo que pulsa la persona.
const vscode = require('vscode');
const { randomBytes } = require('node:crypto');

function crearTablero({ extensionUri, alPulsar }) {
  let panel;
  let estado = {};
  const enviar = () => panel?.webview.postMessage(estado);

  function html(webview) {
    const nonce = randomBytes(16).toString('hex');
    const recurso = (n) => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', n));
    return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${recurso('tablero.css')}">
<title>Adversario</title>
</head>
<body><main id="tablero"></main><script nonce="${nonce}" src="${recurso('tablero.js')}"></script></body>
</html>`;
  }

  return {
    abrir({ alLado = false } = {}) {
      if (panel) { panel.reveal(undefined, alLado); return; }
      panel = vscode.window.createWebviewPanel('adversario.tablero', 'Adversario',
        { viewColumn: alLado ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active, preserveFocus: alLado },
        { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')] });
      panel.iconPath = vscode.Uri.joinPath(extensionUri, 'media', 'icono-pestana.svg');
      panel.onDidDispose(() => { panel = undefined; });
      panel.webview.onDidReceiveMessage((m) => (m?.accion === 'lista' ? enviar() : alPulsar(m)));
      panel.webview.html = html(panel.webview);
    },
    otraColumna: () => (panel?.viewColumn === vscode.ViewColumn.One ? vscode.ViewColumn.Two : vscode.ViewColumn.One),
    actualizar(nuevo) { estado = nuevo; enviar(); },
    dispose() { panel?.dispose(); },
  };
}

module.exports = { crearTablero };
