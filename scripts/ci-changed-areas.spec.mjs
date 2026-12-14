import assert from 'node:assert/strict';
import test from 'node:test';
import { CHANGE_MODE, isPullRequestMergeCommit, resolveChangedAreas } from './ci-changed-areas.mjs';

const BOTH = { api: true, web: true };
const WEB = { api: false, web: true };
const API = { api: true, web: false };
const NONE = { api: false, web: false };

test('lista vazia ou desconhecida roda tudo', () => {
  assert.deepEqual(resolveChangedAreas([]), BOTH);
  assert.deepEqual(resolveChangedAreas(undefined), BOTH);
});

test('mudança só no site não roda a parte da API, exceto tokens/assets compartilhados na imagem API', () => {
  assert.deepEqual(resolveChangedAreas(['apps/web/src/main.ts', 'docs/10-x.md']), WEB);
  assert.deepEqual(resolveChangedAreas(['apps/web/src/styles/_tokens.scss']), BOTH);
  assert.deepEqual(resolveChangedAreas(['apps/web/public/assets/models/hero.glb']), BOTH);
  assert.deepEqual(
    resolveChangedAreas(['apps/web/public/assets/game/terrain/grass.webp'], CHANGE_MODE.DEPLOY),
    BOTH,
  );
});

test('mudança só na API, MCP ou Docker não roda a parte do site', () => {
  assert.deepEqual(resolveChangedAreas(['apps/api/src/a.ts', 'apps/mcp/src/b.ts']), API);
  assert.deepEqual(resolveChangedAreas(['infra/docker/api.Dockerfile']), API);
});

test('shared, scripts, lockfile e workflows rodam tudo', () => {
  for (const file of [
    'packages/shared/src/x.ts',
    'package-lock.json',
    'scripts/a.mjs',
    '.github/workflows/ci.yml',
  ]) {
    assert.deepEqual(resolveChangedAreas([file]), BOTH, file);
  }
});

test('docs não pesam no CI, mas vão com a imagem da API no deploy', () => {
  assert.deepEqual(resolveChangedAreas(['docs/a.md', '.claude/skills/x/SKILL.md']), NONE);
  assert.deepEqual(resolveChangedAreas(['docs/a.md'], CHANGE_MODE.DEPLOY), API);
  assert.deepEqual(resolveChangedAreas(['README.md'], CHANGE_MODE.DEPLOY), API);
  assert.deepEqual(resolveChangedAreas(['.claude/skills/x/SKILL.md'], CHANGE_MODE.DEPLOY), NONE);
});

test('detecta push que é o merge de um PR', () => {
  const sha = 'abc123';
  assert.equal(
    isPullRequestMergeCommit([{ merged_at: '2026-12-10', merge_commit_sha: sha }], sha),
    true,
  );
  assert.equal(isPullRequestMergeCommit([{ merged_at: null, merge_commit_sha: sha }], sha), false);
  assert.equal(
    isPullRequestMergeCommit([{ merged_at: '2026-12-10', merge_commit_sha: 'outro' }], sha),
    false,
  );
  assert.equal(isPullRequestMergeCommit([], sha), false);
});
