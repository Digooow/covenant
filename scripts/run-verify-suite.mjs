import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { findExecutable } from './resolve-executable.mjs';
import { filterPushWavesForFiles, getChangedFilesForPush } from './verify-push-filter.mjs';

export { filterPushWavesForFiles } from './verify-push-filter.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DEFAULT_CONCURRENCY = 4;
const PUSH_STAMP_FILENAME = '.covenant-verify-push-stamp';

export const CI_STATIC_WAVES = [
  [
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
  ],
];

export const TEST_CI_WAVES = [
  ['test:quality-gates', 'test:unit:shared', 'test:unit:api', 'test:unit:web', 'test:unit:mcp'],
];

export const TEST_LOCAL_WAVES = [
  [
    'audit:secrets',
    'audit:boundaries',
    'audit:sonar:loc',
    'audit:prisma',
    'format:check',
    'build:shared',
    'build:mcp',
  ],
  [
    'typecheck:shared',
    'typecheck:api',
    'typecheck:web',
    'typecheck:mcp',
    'lint:shared',
    'lint:api',
    'lint:web',
    'lint:mcp',
    'lint:scripts',
    'audit:duplication',
    'test:quality-gates',
    'test:unit:shared',
    'test:unit:api',
    'test:unit:web',
    'test:unit:mcp',
  ],
];

export const PUSH_WAVES = [
  [
    'audit:secrets',
    'audit:boundaries',
    'audit:sonar:loc',
    'skills:check',
    'audit:prisma',
    'format:check',
    'audit:deps',
    'build:shared',
    'build:mcp',
  ],
  [
    'typecheck:shared',
    'typecheck:api',
    'typecheck:web',
    'typecheck:mcp',
    'lint:shared',
    'lint:api',
    'lint:web',
    'lint:mcp',
    'lint:scripts',
    'audit:duplication',
    'test:quality-gates',
    'test:unit:shared',
    'test:unit:api',
    'test:unit:web',
    'test:unit:mcp',
    'test:e2e:api',
    'build:api',
  ],
  ['build:web'],
  ['audit:ui', 'test:e2e:web', 'audit:docker'],
];

export function getWavesForMode(mode, isCi = process.env.CI === 'true') {
  if (mode === 'test') {
    return isCi ? TEST_CI_WAVES : TEST_LOCAL_WAVES;
  }
  if (mode === 'ci-static') {
    return CI_STATIC_WAVES;
  }
  if (mode === 'push') {
    return PUSH_WAVES;
  }
  throw new Error(`Unsupported --mode="${mode}". Expected "test", "ci-static" or "push".`);
}

export function getAllStagesForMode(mode, isCi = process.env.CI === 'true') {
  return getWavesForMode(mode, isCi).flat();
}

export function resolveNpmInvocation() {
  const npmExecPath = process.env.npm_execpath?.trim();
  if (npmExecPath && /\.[cm]?js$/i.test(npmExecPath) && fs.existsSync(npmExecPath)) {
    return {
      bin: process.execPath,
      prefixArgs: [npmExecPath],
      shell: false,
    };
  }

  const bundledNpmCli = path.join(
    path.dirname(process.execPath),
    'node_modules',
    'npm',
    'bin',
    'npm-cli.js',
  );
  if (fs.existsSync(bundledNpmCli)) {
    return {
      bin: process.execPath,
      prefixArgs: [bundledNpmCli],
      shell: false,
    };
  }

  return {
    bin: process.platform === 'win32' ? 'npm.cmd' : 'npm',
    prefixArgs: [],
    shell: process.platform === 'win32',
  };
}

function getCleanHeadTreeSha(repoRoot) {
  if (!fs.existsSync(path.join(repoRoot, '.git'))) {
    return '';
  }
  const gitBin = findExecutable('git');
  if (!gitBin) {
    return '';
  }
  try {
    const dirtyTracked = execFileSync(gitBin, ['status', '--porcelain', '--untracked-files=no'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (dirtyTracked.length > 0) {
      return '';
    }
    return execFileSync(gitBin, ['rev-parse', 'HEAD^{tree}'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

function runSingleStage(stage, label, npmInvocation, repoRoot) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    console.log(`[verify:${label}] ▶ ${stage}`);

    const child = spawn(npmInvocation.bin, [...npmInvocation.prefixArgs, 'run', stage], {
      cwd: repoRoot,
      shell: npmInvocation.shell,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const chunks = [];
    child.stdout?.on('data', (chunk) => chunks.push(chunk));
    child.stderr?.on('data', (chunk) => chunks.push(chunk));

    child.on('error', (err) => {
      const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
      resolve({
        stage,
        ok: false,
        code: 1,
        elapsedSec,
        output: err.message,
      });
    });

    child.on('close', (code) => {
      const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
      const output = Buffer.concat(chunks).toString('utf8');
      resolve({
        stage,
        ok: code === 0,
        code: code ?? 1,
        elapsedSec,
        output,
      });
    });
  });
}

async function runWave(stages, label, concurrency, npmInvocation, repoRoot) {
  if (stages.length === 0) {
    return;
  }

  let nextIndex = 0;
  let failed = false;
  const failures = [];
  const workerCount = Math.min(concurrency, stages.length);

  async function runNextStage() {
    if (failed || nextIndex >= stages.length) {
      return;
    }
    const idx = nextIndex;
    nextIndex += 1;
    const stage = stages[idx];
    const result = await runSingleStage(stage, label, npmInvocation, repoRoot);
    if (result.ok) {
      console.log(`[verify:${label}] ✓ ${stage} (${result.elapsedSec}s)`);
    } else {
      failed = true;
      console.error(
        `[verify:${label}] ✗ ${stage} failed (exit=${result.code}, ${result.elapsedSec}s)`,
      );
      if (result.output.trim()) {
        console.error(result.output.trimEnd());
      }
      failures.push(result);
    }
    await runNextStage();
  }

  await Promise.all(Array.from({ length: workerCount }, () => runNextStage()));

  if (failures.length > 0) {
    const names = failures.map((item) => item.stage).join(', ');
    throw new Error(`Stage failure in ${names}`);
  }
}

function parseCliArgs(argv) {
  let mode = 'test';
  let noCache = false;
  let full = false;
  let concurrency = DEFAULT_CONCURRENCY;

  for (const arg of argv) {
    if (arg.startsWith('--mode=')) {
      mode = arg.slice('--mode='.length).trim();
    } else if (arg === '--no-cache') {
      noCache = true;
    } else if (arg === '--full') {
      full = true;
    } else if (arg.startsWith('--concurrency=')) {
      const parsed = Number.parseInt(arg.slice('--concurrency='.length), 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        concurrency = parsed;
      }
    }
  }

  return { mode, noCache, full, concurrency };
}

async function runWavesSequentially(waves, index, mode, concurrency, npmInvocation, repoRoot) {
  if (index >= waves.length) {
    return;
  }
  await runWave(waves[index], mode, concurrency, npmInvocation, repoRoot);
  await runWavesSequentially(waves, index + 1, mode, concurrency, npmInvocation, repoRoot);
}

export function resolveGitDir(repoRoot) {
  const dotGit = path.join(repoRoot, '.git');
  if (!fs.existsSync(dotGit)) {
    return null;
  }
  if (fs.statSync(dotGit).isDirectory()) {
    return dotGit;
  }
  const content = fs.readFileSync(dotGit, 'utf8').trim();
  if (!content.startsWith('gitdir:')) {
    return null;
  }
  const target = content.slice('gitdir:'.length).trim();
  return target ? path.resolve(repoRoot, target) : null;
}

function hasCleanMatchingPushStamp(stampPath, cleanTreeSha) {
  if (!stampPath || !cleanTreeSha || !fs.existsSync(stampPath)) {
    return false;
  }
  return fs.readFileSync(stampPath, 'utf8').trim() === cleanTreeSha;
}

function selectVerifyWaves(mode, isCi, full, repoRoot) {
  const waves = getWavesForMode(mode, isCi);
  if (mode !== 'push' || full || isCi) {
    return waves;
  }
  const changedFiles = getChangedFilesForPush(repoRoot);
  if (changedFiles.length === 0) {
    return waves;
  }
  const filtered = filterPushWavesForFiles(waves, changedFiles);
  const totalSelected = filtered.reduce((sum, wave) => sum + wave.length, 0);
  const totalAll = waves.reduce((sum, wave) => sum + wave.length, 0);
  console.log(
    `[verify:push] Changed-area filter: ${changedFiles.length} file(s) -> ${totalSelected} stage(s) (pass --full for all ${totalAll}).`,
  );
  return filtered;
}

function shouldSkipCachedPush(mode, noCache, isCi, stampPath, cleanTreeSha) {
  return mode === 'push' && !noCache && !isCi && hasCleanMatchingPushStamp(stampPath, cleanTreeSha);
}

export async function runVerifySuite({
  mode = 'test',
  noCache = false,
  full = false,
  concurrency = DEFAULT_CONCURRENCY,
  repoRoot = REPO_ROOT,
  isCi = process.env.CI === 'true',
} = {}) {
  const gitDir = resolveGitDir(repoRoot);
  const stampPath = gitDir ? path.join(gitDir, PUSH_STAMP_FILENAME) : '';
  const cleanTreeSha = mode === 'push' && !isCi ? getCleanHeadTreeSha(repoRoot) : '';

  if (shouldSkipCachedPush(mode, noCache, isCi, stampPath, cleanTreeSha)) {
    console.log(
      `[verify:push] PASSED (cached for tree ${cleanTreeSha.slice(0, 8)} — already verified). Pass --no-cache to re-run.`,
    );
    return true;
  }

  const waves = selectVerifyWaves(mode, isCi, full, repoRoot);

  const startedAt = Date.now();
  await runWavesSequentially(waves, 0, mode, concurrency, resolveNpmInvocation(), repoRoot);

  if (cleanTreeSha && gitDir && fs.existsSync(gitDir)) {
    fs.writeFileSync(stampPath, `${cleanTreeSha}\n`, 'utf8');
  }

  const totalSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  const totalStages = waves.reduce((sum, wave) => sum + wave.length, 0);
  console.log(`[verify:${mode}] PASSED all ${totalStages} stage(s) in ${totalSec}s.`);
  return true;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const options = parseCliArgs(process.argv.slice(2));
  try {
    await runVerifySuite(options);
  } catch (error) {
    console.error(`[verify:${options.mode}] FAILED: ${error.message}`);
    process.exitCode = 1;
  }
}
