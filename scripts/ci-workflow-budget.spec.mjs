import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  findFalsyExpressionBranches,
  findUnreapedNamedContainers,
  validateWorkflowsRunnerHygiene,
} from './ci-parity-checks.mjs';
import {
  findSilentCatchBlocks,
  findUnprotectedBabylonMounts,
  findUnsafeRawSqlCalls,
  validateComposeLoopbackPorts,
  validateRootDependenciesHygiene,
} from './security-parity-checks.mjs';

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

test('ci.yml runs full verify on every push (merges included) and gates only changed areas', () => {
  const ciYml = readWorkflow('ci.yml');
  assert.ok(ciYml.includes('node scripts/ci-changed-areas.mjs --mode=ci'));
  assert.ok(!ciYml.includes('pr_merge'), 'main precisa de verify completo antes do deploy');
  for (const gate of ['audit:secrets', 'audit:prisma', 'audit:sonar:loc', 'assets:gate']) {
    assert.ok(ciYml.includes(`npm run ${gate}`), `ci.yml verify missing ${gate}`);
  }
  assert.equal(ciYml.match(/needs\.changes\.outputs\.web == 'true'/g)?.length, 2);
  assert.ok((ciYml.match(/needs\.changes\.outputs\.api == 'true'/g)?.length ?? 0) >= 4);
});

test('deploy.yml runs only after CI Verification succeeds and deploys changed targets', () => {
  const deployYml = readWorkflow('deploy.yml');
  assert.match(deployYml, /workflow_run:/);
  assert.ok(deployYml.includes("workflows: ['CI Verification & Docker Build']"));
  assert.ok(
    !deployYml.split(/\r?\n/).some((line) => line.trim() === 'push:'),
    'deploy.yml must not trigger directly on push.',
  );
  assert.ok(deployYml.includes('/health/ready'));
  assert.ok(deployYml.includes('exit 1'));
  assert.ok(deployYml.includes('node scripts/ci-changed-areas.mjs --mode=deploy'));
  assert.ok(deployYml.includes("if: needs.changes.outputs.api == 'true'"));
  assert.ok(deployYml.includes("needs.changes.outputs.web == 'true'"));
});

test('Cloudflare Pages project variable is interpolated by GitHub Actions', () => {
  const deployYml = readWorkflow('deploy.yml');
  assert.ok(deployYml.includes('--project-name=${{ vars.CF_PAGES_PROJECT }}'));
  assert.ok(!deployYml.includes('--project-name=$CF_PAGES_PROJECT'));
  assert.ok(deployYml.includes('Validate Cloudflare Pages project variable'));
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

test('API image leaves the web public assets (music, 3D models, textures) out of the build', () => {
  const dockerignore = fs.readFileSync(path.join(REPO_ROOT, '.dockerignore'), 'utf8');
  const dockerfile = fs.readFileSync(path.join(REPO_ROOT, 'infra/docker/api.Dockerfile'), 'utf8');
  const lines = dockerignore.split(/\r?\n/);
  assert.ok(lines.includes('apps/web/*'));
  assert.ok(!lines.some((line) => line.startsWith('!apps/web/public')));
  assert.doesNotMatch(dockerfile, /apps\/web\/public/);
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

test('self-hosted runner installer declares the Docker Desktop credential helper for buildx pushes', () => {
  const installer = fs.readFileSync(
    path.join(REPO_ROOT, 'scripts', 'runner-local', 'instalar-runner-wsl.sh'),
    'utf8',
  );
  assert.ok(installer.includes('"credsStore": "desktop.exe"'));
  assert.ok(installer.includes('docker-credential-desktop.exe'));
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

test('workflow expressions never short-circuit falsy values in && ... || branches', () => {
  assert.equal(
    findFalsyExpressionBranches(
      "          fetch-depth: ${{ vars.SONAR_CI_SCAN == 'true' && 0 || 1 }}",
      'ci.yml',
    ).length,
    1,
  );
  assert.equal(
    findFalsyExpressionBranches(
      "          flag: ${{ vars.ENABLED == 'true' && false || true }}",
      'ci.yml',
    ).length,
    1,
  );
  assert.equal(
    findFalsyExpressionBranches(
      "          val: ${{ vars.ENABLED == 'true' && '' || 'fallback' }}",
      'ci.yml',
    ).length,
    1,
  );
  assert.deepEqual(
    findFalsyExpressionBranches(
      "          fetch-depth: ${{ vars.SONAR_CI_SCAN == 'true' && '0' || '1' }}\n          upload: ${{ (github.event.repository.private == false || vars.ENABLE_CODEQL_UPLOAD == 'true') && 'always' || 'never' }}",
      'ci.yml',
    ),
    [],
  );
  assert.deepEqual(validateWorkflowsRunnerHygiene(REPO_ROOT), []);
});

test('MEL-33 — guardrails block *Unsafe SQL, silent catches, unprotected Babylon mounts, non-loopback Compose ports and root runtime deps', () => {
  assert.equal(
    findUnsafeRawSqlCalls('rag.repository.ts', 'await this.prisma.$queryRawUnsafe("SELECT 1");')
      .length,
    1,
  );
  assert.equal(
    findUnsafeRawSqlCalls('rag.repository.ts', 'await this.prisma.$executeRawUnsafe("DELETE 1");')
      .length,
    1,
  );
  assert.deepEqual(
    findUnsafeRawSqlCalls('rag.repository.ts', 'await this.prisma.$queryRaw`SELECT 1`;'),
    [],
  );

  assert.equal(
    findSilentCatchBlocks('rag.repository.ts', 'try { x(); } catch { return []; }').length,
    1,
  );
  assert.equal(
    findSilentCatchBlocks('world.component.ts', 'try { x(); } catch (err) {}').length,
    1,
  );
  assert.deepEqual(
    findSilentCatchBlocks(
      'rag.repository.ts',
      'try { x(); } catch (err) { this.logger.warn(err); return []; }',
    ),
    [],
  );

  assert.equal(
    findUnprotectedBabylonMounts(
      'world-sandbox.renderer.ts',
      'const engine = new Engine(canvas); const scene = new Scene(engine);',
    ).length,
    1,
  );
  assert.deepEqual(
    findUnprotectedBabylonMounts(
      'world-sandbox.renderer.ts',
      'const engine = new Engine(canvas); const scene = new Scene(engine); try { await x(); } catch (e) { scene.dispose(); engine.dispose(); throw e; }',
    ),
    [],
  );

  assert.equal(
    validateComposeLoopbackPorts(
      REPO_ROOT,
      'services:\n  redis:\n    ports:\n      - "6379:6379"\n',
    ).length,
    1,
  );
  assert.deepEqual(validateComposeLoopbackPorts(REPO_ROOT), []);

  assert.equal(
    validateRootDependenciesHygiene(REPO_ROOT, {
      dependencies: { gltfpack: '^1.3.0' },
    }).length,
    1,
  );
  assert.deepEqual(validateRootDependenciesHygiene(REPO_ROOT), []);
  assert.match(readWorkflow('ci.yml'), /node scripts\/ci-parity-checks\.mjs --docker-sim/);
});
