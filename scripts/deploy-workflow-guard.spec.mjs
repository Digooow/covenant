import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateDeployWorkflowAndEdgeConfig } from './workflow-parity-checks.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('deploy.yml recusa workflow_run vindo de fork ou de PR', () => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cov-deploy-fork-'));
  try {
    const workflowsDir = path.join(fixtureRoot, '.github', 'workflows');
    fs.mkdirSync(workflowsDir, { recursive: true });
    const realDeploy = fs.readFileSync(
      path.join(REPO_ROOT, '.github', 'workflows', 'deploy.yml'),
      'utf8',
    );
    const unguarded = realDeploy
      .replace("github.event.workflow_run.event == 'push' &&", '')
      .replace('github.event.workflow_run.head_repository.full_name == github.repository &&', '');
    fs.writeFileSync(path.join(workflowsDir, 'deploy.yml'), unguarded);
    const errors = validateDeployWorkflowAndEdgeConfig(fixtureRoot).join('\n');
    assert.match(errors, /workflow_run\.event == 'push'/);
    assert.match(errors, /head_repository\.full_name == github\.repository/);
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }
});
