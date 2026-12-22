import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  enrichGithubRemoteError,
  extractFailureLogExcerpt,
  formatRunnerFailureHint,
  parseCiCliOptions,
  selectTargetRun,
} from './ci-remote-status.mjs';
import {
  buildGithubHeaders,
  fetchTextFollowingSafeRedirects,
  loadLocalDotEnv,
  parseDotEnvLine,
  parseGithubSlug,
} from './remote-env.mjs';
import { checkTypeScriptParity } from './sonar-parity-rules.mjs';
import { formatSonarCeFailureHint, resolveHostUrl } from './sonar-quality-gate.mjs';

test('remote-env — parses .env lines and loads unset keys without overwriting shell env', () => {
  assert.equal(parseDotEnvLine('   # comment'), null);
  assert.equal(parseDotEnvLine(''), null);
  assert.deepEqual(parseDotEnvLine('export GITHUB_TOKEN="tok_123"'), {
    key: 'GITHUB_TOKEN',
    value: 'tok_123',
  });
  assert.deepEqual(parseDotEnvLine("SONAR_TOKEN='sq_abc'"), {
    key: 'SONAR_TOKEN',
    value: 'sq_abc',
  });
  assert.deepEqual(parseDotEnvLine('FOO=bar # inline comment'), {
    key: 'FOO',
    value: 'bar',
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cov-remote-env-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, '.env'),
      'GITHUB_TOKEN=from-dotenv\nSONAR_TOKEN="sonar-from-dotenv"\nEMPTY_VAR=\n',
      'utf8',
    );
    const targetEnv = { GITHUB_TOKEN: 'from-shell', SONAR_TOKEN: '  ' };
    const loaded = loadLocalDotEnv(tmpDir, targetEnv);
    assert.equal(loaded, 2);
    assert.equal(targetEnv.GITHUB_TOKEN, 'from-shell');
    assert.equal(targetEnv.SONAR_TOKEN, 'sonar-from-dotenv');
    assert.equal(targetEnv.EMPTY_VAR, '');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('remote-env — parses HTTPS/SSH GitHub remote slugs and builds auth headers', () => {
  assert.equal(parseGithubSlug('https://github.com/Digooow/covenant.git'), 'Digooow/covenant');
  assert.equal(parseGithubSlug('https://github.com/Digooow/covenant'), 'Digooow/covenant');
  assert.equal(parseGithubSlug('git@github.com:Digooow/covenant.git'), 'Digooow/covenant');
  assert.equal(parseGithubSlug(''), '');

  assert.equal(buildGithubHeaders(''), null);
  assert.equal(buildGithubHeaders('   '), null);
  assert.equal(buildGithubHeaders('tok_test')?.Authorization, 'Bearer tok_test');
});

test('remote-env — strips Authorization header on cross-origin log redirects', async () => {
  let receivedAuthOnTarget = null;
  const targetServer = http.createServer((req, res) => {
    receivedAuthOnTarget = req.headers.authorization ?? null;
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('log line ok\n');
  });
  await new Promise((resolve) => targetServer.listen(0, '127.0.0.1', resolve));
  const targetAddress = targetServer.address();
  const targetPort = typeof targetAddress === 'object' && targetAddress ? targetAddress.port : 0;

  const originServer = http.createServer((_req, res) => {
    res.writeHead(302, { Location: `http://127.0.0.1:${targetPort}/raw-log` });
    res.end();
  });
  await new Promise((resolve) => originServer.listen(0, '127.0.0.1', resolve));
  const originAddress = originServer.address();
  const originPort = typeof originAddress === 'object' && originAddress ? originAddress.port : 0;

  try {
    const text = await fetchTextFollowingSafeRedirects(`http://127.0.0.1:${originPort}/logs`, {
      Authorization: 'Bearer secret-should-not-leak',
    });
    assert.equal(text, 'log line ok\n');
    assert.equal(receivedAuthOnTarget, null);
  } finally {
    originServer.close();
    targetServer.close();
  }
});

test('ci-remote-status — extracts clean error excerpts, selects runs, and enriches auth errors', () => {
  const opts = parseCiCliOptions(['--branch=main', '--limit=5', '--no-logs', '--report']);
  assert.deepEqual(opts, {
    repo: '',
    branch: 'main',
    runId: '',
    limit: 5,
    includeLogs: false,
    reportOnly: true,
  });

  const sampleLog = [
    '2026-12-06T22:00:00.1234567Z \u001b[32mStep 1 passed\u001b[0m',
    '2026-12-06T22:00:01.1234567Z \u001b[31m##[error]Process completed with exit code 1.\u001b[0m',
  ].join('\n');
  const excerpt = extractFailureLogExcerpt(sampleLog);
  assert.deepEqual(excerpt, ['Step 1 passed', '##[error]Process completed with exit code 1.']);
  assert.deepEqual(extractFailureLogExcerpt('   \n  '), ['(empty job log)']);

  const runs = [
    { id: 2, conclusion: 'success' },
    { id: 1, conclusion: 'failure' },
  ];
  assert.equal(selectTargetRun(runs)?.id, 1);
  assert.equal(selectTargetRun(runs, '2')?.id, 2);
  assert.equal(selectTargetRun([], ''), null);

  const missingErr = enrichGithubRemoteError(
    new Error('HTTP 404 from https://api.github.com/repos/Digooow/covenant/actions/runs'),
    'Digooow/covenant',
    false,
  );
  assert.match(missingErr.message, /GITHUB_TOKEN/);
});

test('ci-remote-status & remote-env pass SonarCloud JS/TS parity rules', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  for (const fileName of [
    'remote-env.mjs',
    'ci-remote-log.mjs',
    'ci-remote-status.mjs',
    'sonar-quality-gate.mjs',
  ]) {
    const rel = `scripts/${fileName}`;
    const src = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.deepEqual(checkTypeScriptParity(rel, src), []);
  }
});

test('sonar-quality-gate — normalizes SONAR_HOST_URL wrappers and rejects unsafe/invalid URLs', () => {
  assert.equal(resolveHostUrl('', '   '), 'https://sonarcloud.io');
  assert.equal(resolveHostUrl('https://sonarcloud.io///', ''), 'https://sonarcloud.io');
  assert.equal(
    resolveHostUrl('', '[https://sonarcloud.io](https://sonarcloud.io)'),
    'https://sonarcloud.io',
  );
  assert.equal(resolveHostUrl('', '[SonarCloud](https://sonarcloud.io/)'), 'https://sonarcloud.io');
  assert.equal(resolveHostUrl('', '"https://sonarcloud.io"'), 'https://sonarcloud.io');
  assert.equal(resolveHostUrl('', "'https://sonarcloud.io'"), 'https://sonarcloud.io');
  assert.equal(resolveHostUrl('', '<https://sonarcloud.io>'), 'https://sonarcloud.io');
  assert.equal(resolveHostUrl('', 'http://127.0.0.1:9000/'), 'http://127.0.0.1:9000');
  assert.equal(resolveHostUrl('', 'http://localhost:9000'), 'http://localhost:9000');
  assert.throws(() => resolveHostUrl('', 'http://sonarcloud.io'), /Unsafe SONAR_HOST_URL protocol/);
  assert.throws(() => resolveHostUrl('', 'not-a-url'), /Invalid SONAR_HOST_URL/);
});

test('CI Web stability invariants — no deep @babylonjs/core vi.mock and safe headless pointer lock', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');
  assert.doesNotMatch(
    read('apps/web/src/app/features/world-sandbox/services/world-terrain-texture-array.spec.ts'),
    /vi\.mock\(['"]@babylonjs\/core/,
  );
  assert.match(
    read('apps/web/src/app/features/world-sandbox/services/right-button-guard.ts'),
    /pointerlockchange/,
  );
  assert.match(read('apps/web/e2e/bff-e2e-fixture.ts'), /requestPointerLock/);
  assert.match(read('apps/web/src/app/core/stores/quality.store.ts'), /isSoftwareWebGlRenderer/);
  assert.match(
    read('apps/web/src/app/features/world-sandbox/services/world-sandbox.renderer.ts'),
    /ResizeObserver/,
  );
});

test('sonar-quality-gate — surfaces CE LOC limit error and public visibility hint', () => {
  const ceLocHint = formatSonarCeFailureHint(
    {
      errorMessage:
        "This analysis will make your organization 'digooow' reach the maximum allowed lines limit of 50000.",
    },
    'private',
  );
  assert.match(ceLocHint, /maximum allowed lines limit/);
  assert.match(ceLocHint, /switch it to "public"/);
  const ceOtherHint = formatSonarCeFailureHint(
    { errorMessage: 'Transient error\nline 2' },
    'public',
  );
  assert.equal(ceOtherHint, ' Compute Engine error: Transient error line 2');
  assert.equal(formatSonarCeFailureHint({}, 'private'), '');
});

test('ci-remote-status — surfaces self-hosted Docker hint only when Docker is unavailable', () => {
  const missingDockerHint = formatRunnerFailureHint([
    'bash: line 1: docker: command not found',
    '##[error]Process completed with exit code 127.',
  ]);
  assert.match(missingDockerHint ?? '', /Docker Desktop/);
  assert.match(missingDockerHint ?? '', /wsl -d Ubuntu -- docker version/);

  const daemonDownHint = formatRunnerFailureHint(
    'Cannot connect to the Docker daemon at unix:///var/run/docker.sock.',
  );
  assert.equal(daemonDownHint, missingDockerHint);
  assert.equal(formatRunnerFailureHint(['AssertionError: expected 1 to equal 2']), null);
  assert.equal(formatRunnerFailureHint(''), null);
});
