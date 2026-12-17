import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateAuditSecurityInvariants } from './audit-parity-checks.mjs';
import { validateApiDockerfileBuildContext } from './docker-parity-checks.mjs';
import { findExecutable } from './resolve-executable.mjs';
import { scanRepositorySecrets } from './secrets-parity-checks.mjs';
import {
  validateCodeqlSecurityInvariants,
  validateComposeLoopbackPorts,
  validateRootDependenciesHygiene,
} from './security-parity-checks.mjs';
import {
  validateArgon2TestTimeout,
  validateDeployWorkflowAndEdgeConfig,
  validateSharedTestTimeout,
  validateWorkflowsRunnerHygiene,
} from './workflow-parity-checks.mjs';

export {
  findLongDockerfileRunLines,
  findRunnerBundledNpmError,
  findUnknownDockerfileInstructions,
  parseDockerfileStages,
  validateApiDockerfileBuildContext,
} from './docker-parity-checks.mjs';
export {
  parseGitleaksAllowlist,
  scanRepositorySecrets,
  scanSecretsContent,
} from './secrets-parity-checks.mjs';
export {
  findFalsyExpressionBranches,
  findCodeqlUploadVisibilityCoupling,
  findUnpinnedActionRefs,
  findUnreapedNamedContainers,
  validateCiWorkflowCodeqlGate,
  validateCiWorkflowSonarGate,
  validateDeployWorkflowAndEdgeConfig,
  validateWorkflowsRunnerHygiene,
} from './workflow-parity-checks.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const GIT_SYMLINK_MODE = '120000';

// Symlink versionado (ex.: `node_modules` de um sandbox Linux) vira, num
// checkout no Windows, a troca da pasta real pelo link, e o git apaga em
// cascata pelas junções dos workspaces do npm.
export function parseSymlinkIndexEntries(lsFilesStageOutput) {
  return lsFilesStageOutput
    .split('\0')
    .filter((entry) => entry.startsWith(`${GIT_SYMLINK_MODE} `))
    .map((entry) => entry.slice(entry.indexOf('\t') + 1))
    .map(
      (filePath) => `${filePath}: symlinks must not be committed (git mode ${GIT_SYMLINK_MODE}).`,
    );
}

export function findCommittedSymlinks(repoRoot) {
  const gitBin = findExecutable('git');
  if (!gitBin || !fs.existsSync(path.join(repoRoot, '.git'))) {
    return [];
  }
  const raw = execFileSync(gitBin, ['ls-files', '--stage', '-z'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return parseSymlinkIndexEntries(raw);
}

function validatePrismaMigrations(migrationsDir) {
  if (!fs.existsSync(migrationsDir)) {
    return ['Missing apps/api/prisma/migrations directory.'];
  }
  const dirs = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);

  const errors = [];
  let previousTimestamp = '';
  for (const dirName of dirs) {
    if (!/^\d{14}_[a-z0-9_]+$/.test(dirName)) {
      errors.push(`Invalid Prisma migration folder name: ${dirName}`);
      continue;
    }
    const timestamp = dirName.slice(0, 14);
    if (previousTimestamp && timestamp <= previousTimestamp) {
      errors.push(`Prisma migrations out of chronological order at ${dirName}`);
    }
    previousTimestamp = timestamp;
    const sqlPath = path.join(migrationsDir, dirName, 'migration.sql');
    if (!fs.existsSync(sqlPath) || fs.readFileSync(sqlPath, 'utf8').trim().length === 0) {
      errors.push(`Prisma migration missing non-empty migration.sql: ${dirName}`);
    }
  }
  return errors;
}

function runPrismaValidateCli(repoRoot, schemaPath) {
  const prismaCliCandidates = [
    path.join(repoRoot, 'node_modules', 'prisma', 'build', 'index.js'),
    path.join(repoRoot, 'apps', 'api', 'node_modules', 'prisma', 'build', 'index.js'),
  ];
  const prismaCli = prismaCliCandidates.find((candidate) => fs.existsSync(candidate));
  if (!prismaCli) {
    return ['Unable to locate local Prisma CLI (node_modules/prisma/build/index.js).'];
  }
  try {
    execFileSync(process.execPath, [prismaCli, 'validate', '--schema', schemaPath], {
      cwd: repoRoot,
      env: {
        ...process.env,
        DATABASE_URL: process.env.DATABASE_URL || 'postgresql://mock:mock@127.0.0.1:5432/mock',
        DATABASE_URL_UNPOOLED:
          process.env.DATABASE_URL_UNPOOLED || 'postgresql://mock:mock@127.0.0.1:5432/mock',
      },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return [];
  } catch (error) {
    const detail = String(error?.stderr || error?.stdout || error?.message || error).trim();
    return [`prisma validate failed: ${detail.slice(0, 400)}`];
  }
}

export function validatePrismaSchema(repoRoot) {
  const schemaPath = path.join(repoRoot, 'apps', 'api', 'prisma', 'schema.prisma');
  if (!fs.existsSync(schemaPath)) {
    return ['Missing apps/api/prisma/schema.prisma.'];
  }
  const errors = [];
  const schemaContent = fs.readFileSync(schemaPath, 'utf8');
  if (!schemaContent.includes('directUrl = env("DATABASE_URL_UNPOOLED")')) {
    errors.push('schema.prisma must configure directUrl = env("DATABASE_URL_UNPOOLED").');
  }
  return [
    ...errors,
    ...validatePrismaMigrations(path.join(repoRoot, 'apps', 'api', 'prisma', 'migrations')),
    ...runPrismaValidateCli(repoRoot, schemaPath),
  ];
}

function resolveSarifLevel(result) {
  const suppressed = Array.isArray(result?.suppressions) && result.suppressions.length > 0;
  if (suppressed || result?.kind === 'informational' || result?.kind === 'pass') {
    return null;
  }
  const level = result?.level ?? 'warning';
  return level === 'error' || level === 'warning' ? level : null;
}

function formatSarifResult(sarifFileName, result) {
  const level = resolveSarifLevel(result);
  if (!level) {
    return null;
  }
  const ruleId = result.ruleId ?? 'codeql-rule';
  const loc = result.locations?.[0]?.physicalLocation;
  const uri = loc?.artifactLocation?.uri ?? 'unknown-file';
  const line = loc?.region?.startLine ?? '?';
  const message = result.message?.text ?? 'CodeQL security finding';
  return `${sarifFileName} [${level}] ${ruleId} at ${uri}:${line} -> ${message}`;
}

function collectSarifFindingErrors(sarifFileName, parsed) {
  const errors = [];
  const runs = Array.isArray(parsed?.runs) ? parsed.runs : [];
  for (const run of runs) {
    const results = Array.isArray(run?.results) ? run.results : [];
    for (const result of results) {
      const formatted = formatSarifResult(sarifFileName, result);
      if (formatted) {
        errors.push(formatted);
      }
    }
  }
  return errors;
}

export function validateCodeqlSarifDirectory(sarifDir) {
  if (!fs.existsSync(sarifDir)) {
    return [`CodeQL SARIF directory not found: ${sarifDir}`];
  }
  const sarifFiles = fs
    .readdirSync(sarifDir)
    .filter((name) => name.toLowerCase().endsWith('.sarif'))
    .sort((a, b) => a.localeCompare(b));
  if (sarifFiles.length === 0) {
    return [`No .sarif files found in ${sarifDir}`];
  }

  const errors = [];
  for (const fileName of sarifFiles) {
    const fullPath = path.join(sarifDir, fileName);
    try {
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      errors.push(...collectSarifFindingErrors(fileName, parsed));
    } catch (error) {
      errors.push(`Invalid SARIF JSON in ${fileName}: ${error?.message ?? error}`);
    }
  }
  return errors;
}

function recordCheckResult(failures, prefix, errors, okMessage) {
  if (errors.length > 0) {
    failures.push(...errors.map((e) => `[${prefix}] ${e}`));
    return;
  }
  console.log(okMessage);
}

async function runSecretChecks(failures, options = {}) {
  const { filesCount, findings } = scanRepositorySecrets(REPO_ROOT);
  const invariantErrors = options.skipTsInvariants
    ? []
    : (await import('./invariants-parity-checks.mjs')).validateProductionInvariants(REPO_ROOT);
  const errors = [
    ...findings.map((f) => `[secrets:${f.rule}] ${f.file}:${f.line}`),
    ...validateCodeqlSecurityInvariants(REPO_ROOT),
    ...validateAuditSecurityInvariants(REPO_ROOT),
    ...invariantErrors,
  ];
  if (errors.length > 0) failures.push(...errors);
  else
    console.log(`[ci-parity:secrets] PASSED: 0 secret/CodeQL findings across ${filesCount} files.`);
}

const CLI_CHECKS = [
  [
    '--prisma',
    'prisma',
    () => validatePrismaSchema(REPO_ROOT),
    'schema.prisma & migrations validated.',
  ],
  [
    '--docker-sim',
    'docker-sim',
    () => [
      ...validateApiDockerfileBuildContext(REPO_ROOT),
      ...validateComposeLoopbackPorts(REPO_ROOT),
      ...validateRootDependenciesHygiene(REPO_ROOT),
      ...findCommittedSymlinks(REPO_ROOT),
    ],
    'Dockerfile context, Compose loopback, root deps & no committed symlinks valid.',
  ],
  [
    '--deploy',
    'deploy-config',
    () => [
      ...validateDeployWorkflowAndEdgeConfig(REPO_ROOT),
      ...validateWorkflowsRunnerHygiene(REPO_ROOT),
      ...validateSharedTestTimeout(REPO_ROOT),
      ...validateArgon2TestTimeout(REPO_ROOT),
    ],
    'deploy.yml, Cloudflare edge headers/routes, runner hygiene, shared and Argon2 test timeouts valid.',
  ],
];

async function runCli() {
  const rawArgs = process.argv.slice(2);
  const args = new Set(rawArgs);
  const sarifArg = rawArgs.find((arg) => arg.startsWith('--codeql-sarif='));
  const runAll = args.size === 0 || args.has('--all');
  const failures = [];

  if (runAll || args.has('--secrets')) {
    await runSecretChecks(failures, {
      skipTsInvariants: args.has('--skip-ts-invariants'),
    });
  }
  for (const [flag, prefix, runCheck, okDetail] of CLI_CHECKS) {
    if (runAll || args.has(flag)) {
      recordCheckResult(
        failures,
        prefix,
        runCheck(),
        `[ci-parity:${flag.slice(2)}] PASSED: ${okDetail}`,
      );
    }
  }
  if (sarifArg) {
    const sarifDir = path.resolve(REPO_ROOT, sarifArg.slice('--codeql-sarif='.length));
    recordCheckResult(
      failures,
      'codeql-sarif',
      validateCodeqlSarifDirectory(sarifDir),
      `[ci-parity:codeql-sarif] PASSED: 0 CodeQL error/warning findings in ${sarifDir}.`,
    );
  }
  if (failures.length > 0) {
    console.error('[ci-parity] FAILED:');
    for (const msg of failures) console.error(`  - ${msg}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  await runCli();
}
