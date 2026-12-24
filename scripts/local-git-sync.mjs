/**
 * Atualiza a cópia de teste do `npm run local` para a `origin/main` sem tocar em trabalho local.
 * Só mexe numa cópia com HEAD solta (como a de `git worktree add ../covenant-teste origin/main`),
 * sem mudança em arquivo versionado e sem commit que a `origin/main` não tenha. Uma pasta num
 * branch (a pasta principal do responsável) nunca é atualizada: o script avisa e segue.
 */
import { spawnSync } from 'node:child_process';
import { findExecutable } from './resolve-executable.mjs';

const REMOTE_BRANCH = 'origin/main';
const LOCKFILE = 'package-lock.json';

export const SYNC_ACTIONS = Object.freeze({
  UP_TO_DATE: 'up-to-date',
  UPDATE: 'update',
  SKIP_DIRTY: 'skip-dirty',
  SKIP_LOCAL_COMMITS: 'skip-local-commits',
  SKIP_ON_BRANCH: 'skip-on-branch',
});

/** Decide o que fazer com a cópia a partir do estado do Git (função pura, testada). */
export function decideSync({ onBranch, dirty, headSha, remoteSha, headIsAncestorOfRemote }) {
  if (onBranch) return SYNC_ACTIONS.SKIP_ON_BRANCH;
  if (dirty) return SYNC_ACTIONS.SKIP_DIRTY;
  if (headSha === remoteSha) return SYNC_ACTIONS.UP_TO_DATE;
  if (!headIsAncestorOfRemote) return SYNC_ACTIONS.SKIP_LOCAL_COMMITS;
  return SYNC_ACTIONS.UPDATE;
}

export function createGitRunner(repoRoot, git = findExecutable('git')) {
  return (args) => {
    const result = spawnSync(git ?? 'git', args, { cwd: repoRoot, encoding: 'utf8' });
    return { ok: result.status === 0, out: (result.stdout ?? '').trim() };
  };
}

function readState(runGit) {
  return {
    dirty: runGit(['status', '--porcelain', '--untracked-files=no']).out.length > 0,
    headSha: runGit(['rev-parse', 'HEAD']).out,
    remoteSha: runGit(['rev-parse', REMOTE_BRANCH]).out,
    headIsAncestorOfRemote: runGit(['merge-base', '--is-ancestor', 'HEAD', REMOTE_BRANCH]).ok,
    onBranch: runGit(['symbolic-ref', '-q', 'HEAD']).ok,
  };
}

const SKIP_MESSAGES = Object.freeze({
  [SYNC_ACTIONS.SKIP_ON_BRANCH]:
    'Esta pasta está num branch; só atualizo sozinho a cópia de teste (git worktree com HEAD solta). Rodando com o código atual.',
  [SYNC_ACTIONS.SKIP_DIRTY]:
    'Há arquivos versionados alterados nesta pasta; não atualizei. Rodando com o código atual.',
  [SYNC_ACTIONS.SKIP_LOCAL_COMMITS]:
    'Esta pasta tem commits que a origin/main não tem; não atualizei. Rodando com o código atual.',
});

/**
 * Busca a `origin/main` e anda para ela quando é seguro.
 * Devolve `{ updated, lockfileChanged, message }`.
 */
export function syncWithOrigin(runGit) {
  if (!runGit(['fetch', '--quiet', 'origin', 'main']).ok) {
    return {
      updated: false,
      lockfileChanged: false,
      message: 'Sem acesso à origin; seguindo sem atualizar.',
    };
  }
  const state = readState(runGit);
  const action = decideSync(state);
  if (action !== SYNC_ACTIONS.UPDATE) {
    const upToDate = `Já está na origin/main (${state.headSha.slice(0, 7)}).`;
    return { updated: false, lockfileChanged: false, message: SKIP_MESSAGES[action] ?? upToDate };
  }
  const lockBefore = runGit(['rev-parse', `HEAD:${LOCKFILE}`]).out;
  const move = runGit(['checkout', '--quiet', '--detach', REMOTE_BRANCH]);
  if (!move.ok) {
    return {
      updated: false,
      lockfileChanged: false,
      message: 'Não consegui andar para a origin/main; seguindo com o código atual.',
    };
  }
  const lockAfter = runGit(['rev-parse', `HEAD:${LOCKFILE}`]).out;
  return {
    updated: true,
    lockfileChanged: lockBefore !== lockAfter,
    message: `Atualizado para ${state.remoteSha.slice(0, 7)} (origin/main).`,
  };
}

/** Só pergunta se a `origin/main` andou e a cópia pode segui-la, sem mexer em nada. */
export function hasSafeUpdate(runGit) {
  if (!runGit(['fetch', '--quiet', 'origin', 'main']).ok) return false;
  return decideSync(readState(runGit)) === SYNC_ACTIONS.UPDATE;
}
