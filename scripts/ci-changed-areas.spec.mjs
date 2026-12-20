import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyDeployTargetOverride,
  CHANGE_MODE,
  resolveChangedAreas,
} from './ci-changed-areas.mjs';

const BOTH = { api: true, web: true };
const WEB = { api: false, web: true };
const API = { api: true, web: false };
const NONE = { api: false, web: false };

test('lista vazia ou desconhecida roda tudo', () => {
  assert.deepEqual(resolveChangedAreas([]), BOTH);
  assert.deepEqual(resolveChangedAreas(undefined), BOTH);
});

test('mudança só no site não roda a parte da API, exceto os tokens que vão na imagem da API', () => {
  assert.deepEqual(resolveChangedAreas(['apps/web/src/main.ts', 'docs/10-x.md']), WEB);
  assert.deepEqual(resolveChangedAreas(['apps/web/src/styles/_tokens.scss']), BOTH);
  assert.deepEqual(resolveChangedAreas(['apps/web/public/assets/models/hero.glb']), WEB);
  assert.deepEqual(
    resolveChangedAreas(['apps/web/public/assets/game/terrain/grass.webp'], CHANGE_MODE.DEPLOY),
    WEB,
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

test('arquivos apenas de teste rodam no CI mas não disparam deploy de produção', () => {
  assert.deepEqual(resolveChangedAreas(['apps/web/e2e/covenant-journey.e2e.ts']), WEB);
  assert.deepEqual(
    resolveChangedAreas(['apps/web/e2e/covenant-journey.e2e.ts'], CHANGE_MODE.DEPLOY),
    NONE,
  );
  assert.deepEqual(
    resolveChangedAreas(['apps/web/playwright.config.ts'], CHANGE_MODE.DEPLOY),
    NONE,
  );
  assert.deepEqual(resolveChangedAreas(['apps/api/src/foo.spec.ts']), API);
  assert.deepEqual(resolveChangedAreas(['apps/api/src/foo.spec.ts'], CHANGE_MODE.DEPLOY), NONE);
  assert.deepEqual(
    resolveChangedAreas(['apps/api/test/app.e2e-spec.ts'], CHANGE_MODE.DEPLOY),
    NONE,
  );
});

test('applyDeployTargetOverride respeita alvo manual explícito', () => {
  assert.deepEqual(applyDeployTargetOverride(BOTH, 'api'), API);
  assert.deepEqual(applyDeployTargetOverride(BOTH, 'web'), WEB);
  assert.deepEqual(applyDeployTargetOverride(NONE, 'all'), BOTH);
  assert.deepEqual(applyDeployTargetOverride(WEB, 'auto'), WEB);
  assert.throws(() => applyDeployTargetOverride(BOTH, 'invalid'));
});
