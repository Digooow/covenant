import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  findFalsyExpressionBranches,
  findUnreapedNamedContainers,
  validateWorkflowsRunnerHygiene,
  findCommittedSymlinks,
  parseSymlinkIndexEntries,
} from './ci-parity-checks.mjs';
import { CI_STATIC_WAVES, PUSH_WAVES, filterPushWavesForFiles } from './run-verify-suite.mjs';
import {
  findSilentCatchBlocks,
  findUnprotectedBabylonMounts,
  findUnsafeRawSqlCalls,
  validateComposeLoopbackPorts,
  validateRootDependenciesHygiene,
} from './security-parity-checks.mjs';
import { validateArgon2TestTimeout, validateSharedTestTimeout } from './workflow-parity-checks.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const WORKFLOWS_DIR = path.join(REPO_ROOT, '.github', 'workflows');
const DOCS_ONLY_PATHS = ["'docs/**'", "'**/*.md'", "'.claude/**'", "'.agents/**'", "'.gemini/**'"];
const DOCS_GATE_STEPS = [
  'gitleaks',
  'npm run audit:boundaries',
  'node scripts/ci-parity-checks.mjs --secrets --skip-ts-invariants',
];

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

test('ci.yml and docs-gate.yml scan commit ranges with pinned Gitleaks script', () => {
  const gitleaksScript = fs.readFileSync(
    path.join(REPO_ROOT, 'scripts/run-gitleaks-ci.sh'),
    'utf8',
  );
  assert.ok(!gitleaksScript.includes('\r'), 'scripts/run-gitleaks-ci.sh must use LF line endings');
  for (const token of ['safe.directory', '--log-opts=', '--no-git', '^[0-9a-f]{40}$']) {
    assert.ok(gitleaksScript.includes(token), `run-gitleaks-ci.sh missing ${token}`);
  }
  for (const wfName of ['ci.yml', 'docs-gate.yml']) {
    const wf = readWorkflow(wfName);
    assert.ok(wf.includes('fetch-depth: 50'), `${wfName} missing fetch-depth: 50`);
    assert.ok(
      wf.includes('bash scripts/run-gitleaks-ci.sh'),
      `${wfName} must call shared run-gitleaks-ci.sh`,
    );
    assert.match(wf, /GITLEAKS_IMAGE:.*@sha256:[0-9a-f]{64}/);
    for (const envKey of ['GITLEAKS_EVENT_NAME:', 'GITLEAKS_BEFORE:', 'GITLEAKS_AFTER:']) {
      assert.ok(wf.includes(envKey), `${wfName} missing ${envKey}`);
    }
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
  assert.ok(
    docsGateYml.includes('github.event.pull_request.head.repo.full_name == github.repository'),
  );
  assert.ok(!docsGateYml.includes('${{ github.workspace }}:/repo'));
  assert.ok(!readWorkflow('ci.yml').includes('--skip-ts-invariants'));
  assert.ok(!readWorkflow('deploy.yml').includes("if: env.API_FQDN != ''"));
  assert.ok(
    readWorkflow('ci.yml').includes('env:\n          WORKSPACE_DIR: ${{ github.workspace }}'),
  );
  assert.ok(
    readWorkflow('ci.yml').includes(
      'SONAR_SHA: ${{ github.event.pull_request.head.sha || github.sha }}',
    ),
  );
  const tmpCiDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cov-ci-nodeps-'));
  try {
    for (const fileName of [
      'ci-parity-checks.mjs',
      'audit-parity-checks.mjs',
      'docker-parity-checks.mjs',
      'secrets-parity-checks.mjs',
      'security-parity-checks.mjs',
      'workflow-parity-checks.mjs',
      'resolve-executable.mjs',
    ]) {
      fs.copyFileSync(path.join(REPO_ROOT, 'scripts', fileName), path.join(tmpCiDir, fileName));
    }
    const sarifDir = path.join(tmpCiDir, 'sarif');
    fs.mkdirSync(sarifDir);
    fs.writeFileSync(
      path.join(sarifDir, 'empty.sarif'),
      JSON.stringify({ runs: [{ results: [] }] }),
    );
    const out = execFileSync(
      process.execPath,
      [path.join(tmpCiDir, 'ci-parity-checks.mjs'), `--codeql-sarif=${sarifDir}`],
      { cwd: tmpCiDir, encoding: 'utf8' },
    );
    assert.ok(out.includes('PASSED: 0 CodeQL error/warning findings'));
  } finally {
    fs.rmSync(tmpCiDir, { recursive: true, force: true });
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
      "          fetch-depth: ${{ vars.SONAR_CI_SCAN == 'true' && '0' || '1' }}\n          upload: ${{ vars.ENABLE_CODEQL_UPLOAD == 'true' && 'always' || 'never' }}",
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

test('pipeline speed guards: parallel CI static checks, zero-npm-ci Sonar job, slim cached Dockerfile, targeted deploy, and changed-area verify:push', () => {
  const ciYml = readWorkflow('ci.yml');
  const deployYml = readWorkflow('deploy.yml');
  const sonarScript = fs.readFileSync(
    path.join(REPO_ROOT, 'scripts', 'sonar-quality-gate.mjs'),
    'utf8',
  );
  const dockerfile = fs.readFileSync(
    path.join(REPO_ROOT, 'infra', 'docker', 'api.Dockerfile'),
    'utf8',
  );

  assert.ok(ciYml.includes('node scripts/run-verify-suite.mjs --mode=ci-static'));
  const ciStatic = CI_STATIC_WAVES.flat();
  for (const requiredStatic of [
    'typecheck:shared',
    'typecheck:api',
    'typecheck:web',
    'typecheck:mcp',
    'lint:shared',
    'lint:api',
    'lint:web',
    'lint:mcp',
    'lint:scripts',
    'format:check',
    'audit:duplication',
  ]) {
    assert.ok(
      ciStatic.includes(requiredStatic),
      `Missing CI_STATIC_WAVES stage: ${requiredStatic}`,
    );
  }
  const sonarJob = ciYml.slice(ciYml.indexOf('  sonarqube:'), ciYml.indexOf('  sast:'));
  assert.ok(!sonarJob.includes('npm ci'), 'sonarqube job must not run npm ci for remote polling');
  assert.ok(
    !sonarScript
      .split(/\r?\n/)
      .some((line) => line.startsWith('import ') && line.includes("'jscpd'")),
  );
  assert.ok(
    !sonarScript
      .split(/\r?\n/)
      .some((line) => line.startsWith('import ') && line.includes('sonar-parity-rules')),
  );
  assert.ok(ciYml.includes('group: ci-integration-ports'));
  assert.ok(ciYml.includes('docker build -f infra/docker/api.Dockerfile -t covenant-api:ci .'));
  assert.ok(deployYml.includes('docker push "${ACR_NAME}.azurecr.io/covenant-api:${IMAGE_TAG}"'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cov-sonar-nodeps-'));
  try {
    for (const scriptName of [
      'sonar-quality-gate.mjs',
      'remote-env.mjs',
      'resolve-executable.mjs',
    ]) {
      fs.copyFileSync(path.join(REPO_ROOT, 'scripts', scriptName), path.join(tmpDir, scriptName));
    }
    const moduleUrl = pathToFileURL(path.join(tmpDir, 'sonar-quality-gate.mjs')).href;
    const out = execFileSync(
      process.execPath,
      ['-e', `import(${JSON.stringify(moduleUrl)}).then(() => console.log('ZERO_DEPS_OK'))`],
      { cwd: tmpDir, encoding: 'utf8' },
    );
    assert.ok(out.includes('ZERO_DEPS_OK'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  assert.ok(deployYml.includes('target:'));
  assert.ok(deployYml.includes('--target="$DEPLOY_TARGET"'));
  assert.ok(deployYml.includes('cache-to: type=gha,scope=api-image,mode=max'));
  assert.ok(!deployYml.includes('npm ci --workspace=covenant-api'));
  assert.ok(deployYml.includes('az extension show --name containerapp'));
  assert.ok(deployYml.includes('npm pack prisma@6.19.3'));
  assert.ok(deployYml.includes('Prisma tarball integrity mismatch'));
  assert.ok(deployYml.includes('az extension add --name containerapp --version 1.3.0b6 --yes'));
  assert.ok(deployYml.includes('az config set extension.use_dynamic_install=no'));
  assert.ok(deployYml.includes("if: github.event_name == 'workflow_dispatch'"));

  const composeYml = fs.readFileSync(
    path.join(REPO_ROOT, 'infra', 'docker', 'docker-compose.yml'),
    'utf8',
  );
  const unpinnedComposeImages = composeYml
    .split(/\r?\n/)
    .map((line) => /^\s*image:\s*(\S+)/.exec(line)?.[1])
    .filter((img) => img && img !== 'covenant-api:local' && !/@sha256:[0-9a-f]{64}$/.test(img));
  assert.deepEqual(unpinnedComposeImages, []);
  for (const service of ['redpanda-console:', 'promtail:', 'datadog-agent:']) {
    assert.ok(composeYml.includes(service), `docker-compose.yml missing ${service}`);
  }
  assert.ok(composeYml.includes('http://127.0.0.1:8080/admin/health'));
  assert.ok(composeYml.includes('http://127.0.0.1:9080/metrics'));
  assert.ok(composeYml.includes('"agent", "health", "-t", "5"'));
  assert.ok(composeYml.includes('INCLUDE_DEVKIT_DOCS: ${DEVKIT_AGENT_ENABLED:-false}'));

  assert.match(dockerfile, /FROM node:22-slim@sha256:[0-9a-f]{64} AS base/);
  assert.ok(dockerfile.includes('ARG INCLUDE_DEVKIT_DOCS=false'));
  assert.ok(dockerfile.includes('FROM devkit-assets-${INCLUDE_DEVKIT_DOCS} AS devkit-assets'));
  assert.ok(dockerfile.includes('/app/node_modules/prisma'));
  const prodInstallIdx = dockerfile.indexOf('npm ci --omit=dev');
  const prismaCopyIdx = dockerfile.indexOf('COPY apps/api/prisma/ apps/api/prisma/');
  assert.ok(prodInstallIdx > 0 && prismaCopyIdx > prodInstallIdx);

  const flat = (waves) => waves.flat();
  assert.deepEqual(flat(filterPushWavesForFiles(PUSH_WAVES, [])), flat(PUSH_WAVES));
  assert.deepEqual(flat(filterPushWavesForFiles(PUSH_WAVES, ['docs/10.md'])), [
    'audit:secrets',
    'audit:boundaries',
    'audit:sonar:loc',
    'skills:check',
  ]);
  const webE2eStages = flat(filterPushWavesForFiles(PUSH_WAVES, ['apps/web/e2e/journey.e2e.ts']));
  assert.ok(webE2eStages.includes('test:e2e:web'));
  assert.ok(!webE2eStages.includes('audit:ui'));
  assert.ok(!webE2eStages.includes('audit:docker'));
  assert.ok(!webE2eStages.includes('test:e2e:api'));
  const apiStages = flat(filterPushWavesForFiles(PUSH_WAVES, ['apps/api/src/app.module.ts']));
  assert.ok(apiStages.includes('build:api'));
  assert.ok(apiStages.includes('audit:docker'));
  assert.ok(!apiStages.includes('build:web'));
  assert.ok(!apiStages.includes('test:e2e:web'));

  const realBffRunner = fs.readFileSync(
    path.join(REPO_ROOT, 'scripts', 'run-real-bff-e2e.mjs'),
    'utf8',
  );
  assert.ok(realBffRunner.includes('STATIC_FILES.get('));
  assert.ok(!realBffRunner.includes('path.resolve(WEB_DIST_DIR, relPath)'));
  assert.ok(realBffRunner.includes("pathname.startsWith('/socket.io/')"));
  assert.ok(realBffRunner.includes("server.on('upgrade', proxyWebSocketUpgrade)"));
});

test('shared test timeout guard: planet sweeps keep a 60 s limit on loaded runners', () => {
  const shortTimeout =
    'const PLANET_SWEEP_TIMEOUT_MS = 5_000;\ntestTimeout: PLANET_SWEEP_TIMEOUT_MS,';
  const unusedTimeout = 'const PLANET_SWEEP_TIMEOUT_MS = 60_000;';

  assert.equal(validateSharedTestTimeout(REPO_ROOT, "include: ['src/**/*.spec.ts']").length, 1);
  assert.equal(validateSharedTestTimeout(REPO_ROOT, shortTimeout).length, 1);
  assert.equal(validateSharedTestTimeout(REPO_ROOT, unusedTimeout).length, 1);
  assert.deepEqual(validateSharedTestTimeout(REPO_ROOT), []);
});

test('Argon2 test timeout guard: API specs with real Argon2id keep the longer Jest limit', () => {
  const withoutTimeout = {
    file: 'apps/api/src/a.spec.ts',
    content: "import * as argon2 from 'argon2';",
  };
  const serviceOnly = { file: 'apps/api/src/b.spec.ts', content: 'new CredentialsAuthService(' };
  const guarded = {
    file: 'apps/api/src/c.spec.ts',
    content: "import * as argon2 from 'argon2';\njest.setTimeout(ARGON2_TEST_TIMEOUT_MS);",
  };

  assert.equal(validateArgon2TestTimeout(REPO_ROOT, [withoutTimeout]).length, 1);
  assert.equal(validateArgon2TestTimeout(REPO_ROOT, [serviceOnly]).length, 1);
  assert.deepEqual(validateArgon2TestTimeout(REPO_ROOT, [guarded]), []);
  assert.deepEqual(validateArgon2TestTimeout(REPO_ROOT), []);
});

test('world E2E on software WebGL: shared limits and a fake socket that never times out mid-test', () => {
  const readE2e = (file) => fs.readFileSync(path.join(REPO_ROOT, 'apps/web/e2e', file), 'utf8');

  assert.match(
    readE2e('bff-e2e-world.data.ts'),
    /HANDSHAKE_PING_INTERVAL_MS = WORLD_TEST_TIMEOUT_MS \* 2;/,
  );
  assert.ok(
    readE2e('bff-e2e-world.data.ts').includes('"pingInterval":${HANDSHAKE_PING_INTERVAL_MS}'),
  );
  for (const file of [
    'admin-books-flight.e2e.ts',
    'covenant-journey.e2e.ts',
    'webgl-resilience.e2e.ts',
  ]) {
    assert.match(readE2e(file), /test\.setTimeout\(WORLD_TEST_TIMEOUT_MS\)/);
    assert.doesNotMatch(readE2e(file), /test\.setTimeout\(\d/);
  }
});

test('committed symlinks are rejected so a cloud-sandbox node_modules link never reaches Windows checkouts', () => {
  const sandboxSymlinkIndex = [
    `120000 ${'c'.repeat(40)} 0\tnode_modules`,
    `100644 ${'a'.repeat(40)} 0\tpackage.json`,
  ].join('\0');
  assert.deepEqual(
    parseSymlinkIndexEntries(sandboxSymlinkIndex).map((err) => err.split(':')[0]),
    ['node_modules'],
  );
  assert.deepEqual(findCommittedSymlinks(REPO_ROOT), []);
});
