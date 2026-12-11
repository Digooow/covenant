import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { findUnreapedNamedContainers } from './ci-parity-checks.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const WORKFLOWS_DIR = path.join(REPO_ROOT, '.github', 'workflows');
const DOCS_ONLY_PATHS = ["'docs/**'", "'**/*.md'", "'.claude/**'", "'.agents/**'", "'.gemini/**'"];
const DOCS_GATE_STEPS = ['gitleaks', 'npm run audit:boundaries', 'npm run audit:secrets'];

const readWorkflow = (name) => fs.readFileSync(path.join(WORKFLOWS_DIR, name), 'utf8');

test('ci.yml cancels superseded runs, skips docs-only changes and caches Docker layers', () => {
  const ciYml = readWorkflow('ci.yml');
  assert.match(ciYml, /concurrency:\n\s+group: ci-/);
  assert.match(ciYml, /cancel-in-progress: true/);
  assert.match(ciYml, /paths-ignore:/);
  assert.match(ciYml, /cache-from: type=gha/);
  for (const docsPath of DOCS_ONLY_PATHS) {
    assert.ok(ciYml.includes(docsPath), `ci.yml paths-ignore missing ${docsPath}`);
  }
});

test('ci.yml skips heavy jobs on PR merge pushes and runs only changed areas', () => {
  const ciYml = readWorkflow('ci.yml');
  assert.ok(ciYml.includes('node scripts/ci-changed-areas.mjs --mode=ci'));
  assert.equal(ciYml.match(/needs\.changes\.outputs\.pr_merge != 'true'/g)?.length, 3);
  assert.equal(ciYml.match(/needs\.changes\.outputs\.web == 'true'/g)?.length, 2);
  assert.ok((ciYml.match(/needs\.changes\.outputs\.api == 'true'/g)?.length ?? 0) >= 4);
});

test('deploy.yml only deploys the targets that changed', () => {
  const deployYml = readWorkflow('deploy.yml');
  assert.ok(deployYml.includes('node scripts/ci-changed-areas.mjs --mode=deploy'));
  assert.ok(deployYml.includes("if: needs.changes.outputs.api == 'true'"));
  assert.ok(deployYml.includes("needs.changes.outputs.web == 'true'"));
});

test('docs-gate.yml keeps secret and boundary checks on docs-only changes', () => {
  const docsGateYml = readWorkflow('docs-gate.yml');
  for (const docsPath of DOCS_ONLY_PATHS) {
    assert.ok(docsGateYml.includes(docsPath), `docs-gate.yml paths missing ${docsPath}`);
  }
  for (const step of DOCS_GATE_STEPS) {
    assert.ok(docsGateYml.includes(step), `docs-gate.yml missing ${step}`);
  }
});

test('deploy.yml queues production deploys without cancelling a running one', () => {
  assert.match(
    readWorkflow('deploy.yml'),
    /group: deploy-production\n\s+cancel-in-progress: false/,
  );
});

test('every workflow job declares timeout-minutes', () => {
  for (const name of ['ci.yml', 'deploy.yml', 'docs-gate.yml']) {
    const yml = readWorkflow(name);
    const jobCount = yml.match(/^ {4}runs-on:/gm)?.length ?? 0;
    const timeoutCount = yml.match(/^ {4}timeout-minutes:/gm)?.length ?? 0;
    assert.equal(timeoutCount, jobCount, `${name}: every job must declare timeout-minutes.`);
  }
});

test('deploy.yml reuses the CI Docker layer cache when pushing the API image', () => {
  assert.match(readWorkflow('deploy.yml'), /cache-from: type=gha,scope=api-image/);
});

test('API image leaves the web music out of the Docker build context', () => {
  const dockerignore = fs.readFileSync(path.join(REPO_ROOT, '.dockerignore'), 'utf8');
  assert.ok(dockerignore.split(/\r?\n/).includes('apps/web/public/assets/game/audio'));
});

test('every workflow job can move to the self-hosted runner through vars.CI_RUNNER', () => {
  for (const name of ['ci.yml', 'deploy.yml', 'docs-gate.yml']) {
    const runsOn = readWorkflow(name).match(/^ {4}runs-on:.*$/gm) ?? [];
    assert.ok(runsOn.length > 0, `${name}: no jobs found.`);
    for (const line of runsOn) {
      assert.equal(
        line.trim(),
        "runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}",
        `${name}: ${line}`,
      );
    }
  }
});

test('named CI containers are removed before reuse on the persistent self-hosted runner', () => {
  const run = 'docker run -d --name covenant-ci-s3 -p 9000:9000 img';
  assert.equal(findUnreapedNamedContainers(run, 'ci.yml').length, 1);
  assert.equal(
    findUnreapedNamedContainers(`${run}\ndocker rm -f covenant-ci-s3`, 'ci.yml').length,
    1,
  );
  assert.deepEqual(
    findUnreapedNamedContainers(`docker rm -f covenant-ci-s3\n${run}`, 'ci.yml'),
    [],
  );
  assert.match(readWorkflow('ci.yml'), /if: always\(\)\n\s+run: docker rm -f covenant-ci-s3/);
});
