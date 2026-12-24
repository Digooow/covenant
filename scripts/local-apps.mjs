/**
 * Processos da API (nest --watch) e da web (ng serve) do `npm run local`, com parada da árvore
 * inteira: no Windows o `npm.cmd` roda dentro de um cmd, e matar só ele deixava o node filho
 * segurando as portas 3100/4300 na hora de reiniciar depois de uma atualização.
 */
import { spawn, spawnSync } from 'node:child_process';

/** Comando que derruba o processo e os filhos dele (função pura, testada). */
export function treeKillCommand(pid, platform = process.platform) {
  if (platform === 'win32') {
    return { command: 'taskkill', args: ['/pid', String(pid), '/T', '/F'] };
  }
  return null;
}

function killTree(child) {
  if (child.exitCode !== null || child.pid === undefined) return;
  const windowsKill = treeKillCommand(child.pid);
  if (windowsKill) {
    spawnSync(windowsKill.command, windowsKill.args, { stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch (error) {
    console.error(`[local] não consegui parar o processo ${child.pid}: ${error.message}`);
  }
}

function waitForExit(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => child.once('exit', () => resolve()));
}

/**
 * Sobe API e web. `onUnexpectedExit` é chamado se um dos dois cair sozinho.
 * Devolve `stop()`, que derruba os dois e espera eles saírem.
 */
export function startApps({ npmCommand, shell, cwd, env, webArgs, onUnexpectedExit }) {
  const options = { cwd, env, stdio: 'inherit', shell, detached: process.platform !== 'win32' };
  const children = [
    spawn(npmCommand, ['run', 'start:dev', '--workspace=covenant-api'], options),
    spawn(npmCommand, ['run', 'start', '--workspace=covenant-web', '--', ...webArgs], options),
  ];
  let stopping = false;
  const stop = async () => {
    stopping = true;
    children.forEach((child) => killTree(child));
    await Promise.all(children.map((child) => waitForExit(child)));
  };
  children.forEach((child) =>
    child.once('exit', () => {
      if (!stopping) onUnexpectedExit();
    }),
  );
  return { stop };
}
