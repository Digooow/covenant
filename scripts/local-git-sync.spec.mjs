import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SYNC_ACTIONS, decideSync, hasSafeUpdate, syncWithOrigin } from './local-git-sync.mjs';

const CLEAN_DETACHED = {
  onBranch: false,
  dirty: false,
  headSha: 'aaaaaaa1',
  remoteSha: 'bbbbbbb2',
  headIsAncestorOfRemote: true,
};

/** Git falso: responde pelo primeiro argumento (e pelo segundo, no rev-parse). */
function fakeGit(overrides = {}) {
  const calls = [];
  const answers = {
    fetch: { ok: true, out: '' },
    status: { ok: true, out: '' },
    'rev-parse HEAD': { ok: true, out: 'aaaaaaa1' },
    'rev-parse origin/main': { ok: true, out: 'bbbbbbb2' },
    'merge-base': { ok: true, out: '' },
    'symbolic-ref': { ok: false, out: '' },
    checkout: { ok: true, out: '' },
    ...overrides,
  };
  const runGit = (args) => {
    calls.push(args.join(' '));
    const key = args[0] === 'rev-parse' ? `rev-parse ${args[1]}` : args[0];
    return answers[key] ?? { ok: true, out: '' };
  };
  return { runGit, calls };
}

describe('local-git-sync', () => {
  it('só atualiza uma cópia de teste limpa que ficou para trás', () => {
    assert.equal(decideSync(CLEAN_DETACHED), SYNC_ACTIONS.UPDATE);
    assert.equal(decideSync({ ...CLEAN_DETACHED, remoteSha: 'aaaaaaa1' }), SYNC_ACTIONS.UP_TO_DATE);
  });

  it('nunca mexe numa pasta num branch, com mudanças ou com commits locais', () => {
    assert.equal(decideSync({ ...CLEAN_DETACHED, onBranch: true }), SYNC_ACTIONS.SKIP_ON_BRANCH);
    assert.equal(decideSync({ ...CLEAN_DETACHED, dirty: true }), SYNC_ACTIONS.SKIP_DIRTY);
    assert.equal(
      decideSync({ ...CLEAN_DETACHED, headIsAncestorOfRemote: false }),
      SYNC_ACTIONS.SKIP_LOCAL_COMMITS,
    );
  });

  it('anda para a origin/main e avisa quando o lockfile mudou', () => {
    let lockReads = 0;
    const { runGit, calls } = fakeGit();
    const wrapped = (args) => {
      if (args[0] === 'rev-parse' && args[1] === 'HEAD:package-lock.json') {
        lockReads += 1;
        return { ok: true, out: lockReads === 1 ? 'lock-old' : 'lock-new' };
      }
      return runGit(args);
    };
    const result = syncWithOrigin(wrapped);
    assert.equal(result.updated, true);
    assert.equal(result.lockfileChanged, true);
    assert.ok(calls.includes('checkout --quiet --detach origin/main'));
  });

  it('não roda checkout na pasta principal com branch', () => {
    const { runGit, calls } = fakeGit({ 'symbolic-ref': { ok: true, out: 'refs/heads/main' } });
    const result = syncWithOrigin(runGit);
    assert.equal(result.updated, false);
    assert.ok(!calls.some((call) => call.startsWith('checkout')));
    assert.equal(hasSafeUpdate(runGit), false);
  });

  it('segue sem atualizar quando a origin não responde', () => {
    const { runGit } = fakeGit({ fetch: { ok: false, out: '' } });
    assert.equal(syncWithOrigin(runGit).updated, false);
    assert.equal(hasSafeUpdate(runGit), false);
  });
});
