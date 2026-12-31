// Motor alternativo: usa el Claude Code instalado, con la sesión que ya tenga iniciada.
const { spawn } = require('node:child_process');
const os = require('node:os');

const LIMITE_MS = 5 * 60 * 1000;
// Sin herramientas ni personalizaciones: Claude solo recibe el prompt y contesta, no puede leer ni tocar ficheros.
const ARGUMENTOS = ['-p', '--safe-mode', '--tools', '', '--no-session-persistence', '--output-format', 'json',
  '--system-prompt', 'Sigue las instrucciones del mensaje y responde solo en el formato que pide.'];

const fallo = (mensaje, code = 'CLAUDE') => Object.assign(new Error(mensaje), { code });

/** @returns {Promise<string>} la respuesta de Claude. El prompt va por la entrada estándar porque puede ser muy largo. */
function preguntarAClaude({ ruta, modelo, prompt, token, lanzar = spawn }) {
  return new Promise((resolver, rechazar) => {
    if (token?.isCancellationRequested) { rechazar(fallo('Revisión cancelada.')); return; }
    const p = lanzar(ruta, [...ARGUMENTOS, ...(modelo ? ['--model', modelo] : [])], { cwd: os.tmpdir(), windowsHide: true });
    let salida = '';
    let errores = '';
    let aviso;
    const parar = (motivo) => { aviso ??= motivo; p.kill(); };
    const reloj = setTimeout(() => parar('Claude Code ha tardado demasiado.'), LIMITE_MS);
    const escucha = token?.onCancellationRequested(() => parar('Revisión cancelada.'));
    const limpiar = () => { clearTimeout(reloj); escucha?.dispose(); };
    p.stdout.setEncoding('utf8').on('data', (t) => { salida += t; });
    p.stderr.setEncoding('utf8').on('data', (t) => { errores += t; });
    p.stdin.on('error', () => {}); // Si el proceso muere antes de leer, el motivo llega por 'close'.
    p.on('error', (e) => {
      limpiar();
      rechazar(e.code === 'ENOENT' ? fallo('no encuentro Claude Code. Instala su extensión o indica la ruta en los ajustes.') : fallo(e.message));
    });
    p.on('close', (codigo) => {
      limpiar();
      if (aviso) { rechazar(fallo(aviso)); return; }
      let r;
      try { r = JSON.parse(salida); } catch { /* se informa abajo */ }
      if (codigo === 0 && r && !r.is_error && typeof r.result === 'string') resolver(r.result);
      else rechazar(fallo(`Claude Code ha fallado: ${(r?.result || errores || salida || `código ${codigo}`).trim().slice(0, 300)}`));
    });
    p.stdin.end(prompt);
  });
}

module.exports = { preguntarAClaude };
