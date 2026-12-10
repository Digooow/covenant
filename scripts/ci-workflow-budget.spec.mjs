import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const WORKFLOWS_DIR = path.resolve(import.meta.dirname, '..', '.github', 'workflows');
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
