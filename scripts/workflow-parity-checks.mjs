import fs from 'node:fs';
import path from 'node:path';

const FALSY_GHA_BRANCH_RE = /&&\s+(?:-?0|false|null|''|"")\s+\|\|/;
const ACTION_USES_RE = /^\s*(?:-\s+)?uses:\s*([^\s#]+)/;
const PINNED_ACTION_REF_RE = /@[0-9a-f]{40}$/;

function validateRequiredTokens(filePath, missingMessage, tokens, formatError) {
  if (!fs.existsSync(filePath)) return [missingMessage];
  const content = fs.readFileSync(filePath, 'utf8');
  return tokens.filter((token) => !content.includes(token)).map((token) => formatError(token));
}

function findInlineSecretConditions(filePath, workflowName) {
  if (!fs.existsSync(filePath)) return [];
  return fs
    .readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .filter((line) => /^\s*if:/.test(line) && line.includes('secrets.'))
    .map(
      (line) =>
        `${workflowName} must not reference secrets.* inside an if: condition -> ${line.trim()}`,
    );
}

export function findUnreapedNamedContainers(content, workflowName) {
  const errors = [];
  for (const match of content.matchAll(/docker run -d --name (\S+)/g)) {
    const name = match[1];
    const removal = content.indexOf(`docker rm -f ${name}`);
    if (removal === -1 || removal > (match.index ?? 0)) {
      errors.push(
        `${workflowName} must run "docker rm -f ${name}" before "docker run --name ${name}" (self-hosted runners keep containers between jobs).`,
      );
    }
  }
  return errors;
}

// Tag móvel (`@v4`) deixa o dono da Action trocar o código que roda com os
// segredos de deploy; só o SHA do commit é imutável. Actions locais (`./`) e
// imagens `docker://` ficam de fora.
export function findUnpinnedActionRefs(content, workflowName) {
  return content
    .split(/\r?\n/)
    .map((line) => ACTION_USES_RE.exec(line)?.[1])
    .filter((ref) => ref && !ref.startsWith('./') && !ref.startsWith('docker://'))
    .filter((ref) => !PINNED_ACTION_REF_RE.test(ref))
    .map((ref) => `${workflowName} must pin ${ref} to a full commit SHA (owner/repo@<sha> # vX).`);
}

export function findFalsyExpressionBranches(content, workflowName) {
  return content
    .split(/\r?\n/)
    .filter((line) => line.includes('${{') && FALSY_GHA_BRANCH_RE.test(line))
    .map(
      (line) =>
        `${workflowName} uses falsy value in && ... || expression (always falls through to ||) -> ${line.trim()}`,
    );
}

export function validateWorkflowsRunnerHygiene(repoRoot) {
  const workflowsDir = path.join(repoRoot, '.github', 'workflows');
  if (!fs.existsSync(workflowsDir)) {
    return [];
  }
  return fs
    .readdirSync(workflowsDir)
    .filter((name) => name.endsWith('.yml'))
    .flatMap((name) => {
      const content = fs.readFileSync(path.join(workflowsDir, name), 'utf8');
      return [
        ...findUnreapedNamedContainers(content, name),
        ...findFalsyExpressionBranches(content, name),
        ...findUnpinnedActionRefs(content, name),
      ];
    });
}

function validateEdgeRoutesFile(routesPath) {
  if (!fs.existsSync(routesPath)) {
    return ['Missing apps/web/public/_routes.json.'];
  }
  const errors = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(routesPath, 'utf8'));
    if (!Array.isArray(parsed.include) || parsed.include.length === 0) {
      errors.push('apps/web/public/_routes.json must define non-empty include array.');
    }
    if (!Array.isArray(parsed.exclude)) {
      errors.push('apps/web/public/_routes.json must define exclude array.');
    }
  } catch (error) {
    errors.push(`Invalid JSON in apps/web/public/_routes.json: ${error?.message ?? error}`);
  }
  return errors;
}

export function validateDeployWorkflowAndEdgeConfig(repoRoot) {
  const deployPath = path.join(repoRoot, '.github', 'workflows', 'deploy.yml');
  const headersPath = path.join(repoRoot, 'apps', 'web', 'public', '_headers');
  const routesPath = path.join(repoRoot, 'apps', 'web', 'public', '_routes.json');
  const deployContent = fs.existsSync(deployPath) ? fs.readFileSync(deployPath, 'utf8') : '';
  const deployRuleErrors = [];
  if (deployContent?.split(/\r?\n/).some((line) => line.trim() === 'push:')) {
    deployRuleErrors.push('deploy.yml must trigger via workflow_run, not direct push:.');
  }
  if (deployContent.includes('/health/live')) {
    deployRuleErrors.push('deploy.yml must verify /health/ready instead of /health/live.');
  }
  if (deployContent.includes('--project-name=$CF_PAGES_PROJECT')) {
    deployRuleErrors.push(
      'deploy.yml must interpolate CF_PAGES_PROJECT as a GitHub Actions expression.',
    );
  }

  return [
    ...validateRequiredTokens(
      deployPath,
      'Missing .github/workflows/deploy.yml.',
      [
        'workflow_run:',
        "workflows: ['CI Verification & Docker Build']",
        'file: infra/docker/api.Dockerfile',
        'prisma migrate deploy',
        'id: db-secret',
        'exit 1',
        '/health/ready',
        'npm run audit:ui',
        'needs: [changes, deploy-api-azure]',
        'node scripts/ci-changed-areas.mjs --mode=deploy',
        'wrangler-action',
        '--project-name=${{ vars.CF_PAGES_PROJECT }}',
        "github.event.workflow_run.event == 'push'",
        'github.event.workflow_run.head_repository.full_name == github.repository',
        "vars.AUTO_DEPLOY_ON_PUSH == 'true'",
        'environment: production',
        'persist-credentials: false',
      ],
      (token) => `deploy.yml missing required invariant: ${token}`,
    ),
    ...deployRuleErrors,
    ...findInlineSecretConditions(deployPath, 'deploy.yml'),
    ...validateRequiredTokens(
      headersPath,
      'Missing apps/web/public/_headers.',
      ['Strict-Transport-Security:', 'X-Content-Type-Options: nosniff', 'Content-Security-Policy:'],
      (directive) => `apps/web/public/_headers missing ${directive}`,
    ),
    ...validateEdgeRoutesFile(routesPath),
  ];
}

export function validateCiWorkflowSonarGate(repoRoot) {
  const ciPath = path.join(repoRoot, '.github', 'workflows', 'ci.yml');
  return [
    ...validateRequiredTokens(
      ciPath,
      'Missing .github/workflows/ci.yml.',
      [
        "fetch-depth: ${{ vars.SONAR_CI_SCAN == 'true' && '0' || '1' }}",
        'if: github.event.repository.private == true',
        '-Dproject.settings=.sonarcloud.properties',
        "vars.SONAR_ORGANIZATION || 'digooow'",
        "vars.SONAR_PROJECT_KEY || 'Digooow_covenant'",
        'node scripts/sonar-quality-gate.mjs $ARGS',
      ],
      (token) => `ci.yml missing SonarQube gate invariant: ${token}`,
    ),
    ...findInlineSecretConditions(ciPath, 'ci.yml'),
  ];
}

const CODEQL_UPLOAD_LINE_RE = /^\s*upload(?:-database)?:/;

// O upload para o GitHub Code Scanning é só por opt-in (`ENABLE_CODEQL_UPLOAD`):
// atrelado à visibilidade do repositório, um evento com `private == false`
// tentou subir o SARIF com o Code Scanning desligado e derrubou o job.
export function findCodeqlUploadVisibilityCoupling(content, workflowName) {
  return content
    .split(/\r?\n/)
    .filter((line) => CODEQL_UPLOAD_LINE_RE.test(line) && line.includes('repository.'))
    .map(
      (line) =>
        `${workflowName} CodeQL upload must depend only on vars.ENABLE_CODEQL_UPLOAD -> ${line.trim()}`,
    );
}

export function validateCiWorkflowCodeqlGate(repoRoot) {
  const ciPath = path.join(repoRoot, '.github', 'workflows', 'ci.yml');
  const coupling = fs.existsSync(ciPath)
    ? findCodeqlUploadVisibilityCoupling(fs.readFileSync(ciPath, 'utf8'), 'ci.yml')
    : [];
  return [
    ...coupling,
    ...validateRequiredTokens(
      ciPath,
      'Missing .github/workflows/ci.yml.',
      [
        'github/codeql-action/init@',
        'github/codeql-action/analyze@',
        'output: codeql-results',
        'ENABLE_CODEQL_UPLOAD',
        'node scripts/ci-parity-checks.mjs --codeql-sarif=codeql-results',
      ],
      (token) => `ci.yml missing CodeQL SAST gate invariant: ${token}`,
    ),
  ];
}

const SHARED_VITEST_CONFIG = 'packages/shared/vitest.config.mts';
const SHARED_TEST_TIMEOUT_RE = /testTimeout: PLANET_SWEEP_TIMEOUT_MS\b/;
const SHARED_TIMEOUT_VALUE_RE = /PLANET_SWEEP_TIMEOUT_MS = ([\d_]+);/;
const MIN_SHARED_TEST_TIMEOUT_MS = 60_000;

export function validateSharedTestTimeout(repoRoot, configOverride) {
  const content =
    configOverride ?? fs.readFileSync(path.join(repoRoot, SHARED_VITEST_CONFIG), 'utf8');
  const declared = SHARED_TIMEOUT_VALUE_RE.exec(content)?.[1] ?? '0';
  const timeoutMs = Number(declared.replaceAll('_', ''));
  if (SHARED_TEST_TIMEOUT_RE.test(content) && timeoutMs >= MIN_SHARED_TEST_TIMEOUT_MS) {
    return [];
  }
  return [
    `${SHARED_VITEST_CONFIG} must set testTimeout >= ${MIN_SHARED_TEST_TIMEOUT_MS} ms (planet sweeps time out on loaded runners).`,
  ];
}

const API_SPEC_ROOT = 'apps/api/src';
const REAL_ARGON2_RE = /from 'argon2'|new CredentialsAuthService\(/;
const ARGON2_TIMEOUT_USE = 'jest.setTimeout(ARGON2_TEST_TIMEOUT_MS)';

function listApiSpecFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listApiSpecFiles(full);
    return entry.name.endsWith('.spec.ts') ? [full] : [];
  });
}

/** Specs da API que rodam Argon2id de verdade precisam do tempo maior (runner do PC carregado). */
export function validateArgon2TestTimeout(repoRoot, specsOverride) {
  const specs =
    specsOverride ??
    listApiSpecFiles(path.join(repoRoot, API_SPEC_ROOT)).map((file) => ({
      file: path.relative(repoRoot, file),
      content: fs.readFileSync(file, 'utf8'),
    }));
  return specs
    .filter(({ content }) => REAL_ARGON2_RE.test(content) && !content.includes(ARGON2_TIMEOUT_USE))
    .map(
      ({ file }) =>
        `${file} runs real Argon2id and must call ${ARGON2_TIMEOUT_USE} (the 5 s Jest default times out on loaded runners).`,
    );
}
