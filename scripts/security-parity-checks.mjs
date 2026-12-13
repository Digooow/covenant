import fs from 'node:fs';
import path from 'node:path';

const CODEQL_PASSWORD_HEURISTIC =
  /(?:passwd|password|passcode|passphrase|oauth|(?:^|[_-])mfa(?:$|[_-]))/i;
const ALLOWED_OAUTH_COOKIE_HELPERS = new Set(['writeOAuthBindCookie', 'clearOAuthBindCookie']);
const DECL_PREFIXES = ['export ', 'public ', 'private ', 'protected ', 'async ', 'function '];
const METHOD_DECL_RE = /^([a-zA-Z_]\w*)\s*\(/;
const NON_METHOD_KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'constructor']);

function extractMethodDeclName(rawLine) {
  let trimmed = rawLine.trim();
  let changed = true;
  while (changed) {
    changed = false;
    for (const prefix of DECL_PREFIXES) {
      if (trimmed.startsWith(prefix)) {
        trimmed = trimmed.slice(prefix.length).trimStart();
        changed = true;
      }
    }
  }
  const match = METHOD_DECL_RE.exec(trimmed);
  return match ? match[1] : null;
}

function collectApiTsFiles(dirPath, out = []) {
  if (!fs.existsSync(dirPath)) {
    return out;
  }
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectApiTsFiles(fullPath, out);
      continue;
    }
    if (entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) {
      out.push(fullPath);
    }
  }
  return out;
}

function extractCallSnippet(source, openParenIdx) {
  let depth = 0;
  for (let i = openParenIdx; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(openParenIdx, i + 1);
      }
    }
  }
  return source.slice(openParenIdx);
}

export function findInsecureCookieCalls(relPath, content) {
  const findings = [];
  let cursor = 0;
  while (cursor < content.length) {
    const callIdx = content.indexOf('.cookie(', cursor);
    if (callIdx === -1) {
      break;
    }
    const callBody = extractCallSnippet(content, callIdx + '.cookie'.length);
    if (!/\bsecure\s*:\s*true\b/.test(callBody) || !/\bhttpOnly\s*:\s*true\b/.test(callBody)) {
      findings.push(
        `${relPath}: cookie call must declare literal secure: true and httpOnly: true.`,
      );
    }
    cursor = callIdx + '.cookie('.length;
  }
  return findings;
}

export function validateLoggerRedosSafety(content, relPath) {
  const findings = [];
  if (content.includes(String.raw`[\s\S]*?`)) {
    findings.push(
      String.raw`${relPath}: backtracking multiline wildcard [\s\S]*? is forbidden (ReDoS).`,
    );
  }
  if (/\[A-Za-z0-9._%+-]+\+@\[A-Za-z0-9.-\]+\\\./.test(content)) {
    findings.push(`${relPath}: backtracking email regex is forbidden (ReDoS).`);
  }
  return findings;
}

export function findCodeqlSensitiveAuthMethodNames(content, relPath) {
  const findings = [];
  const lines = content.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    const name = extractMethodDeclName(lines[idx]);
    if (!name || NON_METHOD_KEYWORDS.has(name) || ALLOWED_OAUTH_COOKIE_HELPERS.has(name)) {
      continue;
    }
    if (CODEQL_PASSWORD_HEURISTIC.test(name)) {
      findings.push(
        `${relPath}:${idx + 1} method "${name}" matches CodeQL SensitiveDataHeuristics (avoid accidental "oauth"/"ToAuth" or password tokens on session helpers).`,
      );
    }
  }
  return findings;
}

export function findUnsafeRawSqlCalls(relPath, content) {
  const findings = [];
  const lines = content.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    if (/\.\$(?:queryRawUnsafe|executeRawUnsafe)\s*\(/.test(lines[idx])) {
      findings.push(
        `${relPath}:${idx + 1} uses forbidden *Unsafe Prisma raw SQL; use tagged-template $queryRaw/$executeRaw.`,
      );
    }
  }
  return findings;
}

export function findSilentCatchBlocks(relPath, content) {
  const findings = [];
  if (/\bcatch\s*\{\s*(?:return\b|\/\/|\})/.test(content)) {
    findings.push(
      `${relPath}: silent parameterless catch {} is forbidden in repositories and 3D bootstraps; log sanitized diagnostics.`,
    );
  }
  if (/\bcatch\s*\([^)]+\)\s*\{\s*\}/.test(content)) {
    findings.push(
      `${relPath}: empty catch (err) {} block is forbidden; handle or log sanitized diagnostics.`,
    );
  }
  return findings;
}

export function findUnprotectedBabylonMounts(relPath, content) {
  if (!content.includes('new Engine(') && !content.includes('new Scene(')) {
    return [];
  }
  if (!/\btry\s*\{/.test(content) || !content.includes('.dispose()')) {
    return [
      `${relPath}: Engine/Scene bootstrap must wrap async setup in try/catch with deterministic dispose().`,
    ];
  }
  return [];
}

function validateWorldSandboxSecurity(repoRoot) {
  const errors = [];
  const worldSandboxDir = path.join(
    repoRoot,
    'apps',
    'web',
    'src',
    'app',
    'features',
    'world-sandbox',
  );
  for (const filePath of collectApiTsFiles(worldSandboxDir)) {
    const relPath = path.relative(repoRoot, filePath).replaceAll('\\', '/');
    const content = fs.readFileSync(filePath, 'utf8');
    errors.push(
      ...findSilentCatchBlocks(relPath, content),
      ...findUnprotectedBabylonMounts(relPath, content),
    );
  }
  return errors;
}

export function validateCodeqlSecurityInvariants(repoRoot) {
  const errors = [];
  const apiSrcDir = path.join(repoRoot, 'apps', 'api', 'src');
  for (const filePath of collectApiTsFiles(apiSrcDir)) {
    const relPath = path.relative(repoRoot, filePath).replaceAll('\\', '/');
    const content = fs.readFileSync(filePath, 'utf8');
    errors.push(
      ...findInsecureCookieCalls(relPath, content),
      ...findUnsafeRawSqlCalls(relPath, content),
    );
    if (relPath.endsWith('.repository.ts')) {
      errors.push(...findSilentCatchBlocks(relPath, content));
    }
  }
  errors.push(...validateWorldSandboxSecurity(repoRoot));

  for (const relAuthFile of [
    'apps/api/src/modules/auth/session.service.ts',
    'apps/api/src/modules/auth/session-cookies.util.ts',
  ]) {
    const fullPath = path.join(repoRoot, relAuthFile);
    if (fs.existsSync(fullPath)) {
      errors.push(
        ...findCodeqlSensitiveAuthMethodNames(fs.readFileSync(fullPath, 'utf8'), relAuthFile),
      );
    }
  }

  for (const relLogger of [
    'apps/api/src/common/telemetry/structured-logger.service.ts',
    'apps/api/src/common/telemetry/log-redactor.util.ts',
  ]) {
    const fullPath = path.join(repoRoot, relLogger);
    if (fs.existsSync(fullPath)) {
      errors.push(...validateLoggerRedosSafety(fs.readFileSync(fullPath, 'utf8'), relLogger));
    }
  }

  const cryptoPath = path.join(
    repoRoot,
    'apps',
    'api',
    'src',
    'common',
    'security',
    'crypto.service.ts',
  );
  if (fs.existsSync(cryptoPath)) {
    const cryptoSource = fs.readFileSync(cryptoPath, 'utf8');
    if (cryptoSource.includes('createHash(')) {
      errors.push(
        'apps/api/src/common/security/crypto.service.ts must use keyed HMAC (createHmac) instead of unkeyed createHash.',
      );
    }
  }

  const envSchemaPath = path.join(repoRoot, 'apps', 'api', 'src', 'config', 'env.schema.ts');
  if (fs.existsSync(envSchemaPath)) {
    const envSource = fs.readFileSync(envSchemaPath, 'utf8');
    if (!envSource.includes("env.NODE_ENV === 'production' && !env.COOKIE_SECURE")) {
      errors.push('env.schema.ts must require COOKIE_SECURE=true when NODE_ENV=production.');
    }
  }

  return errors;
}

function scanComposePortLine(line, lineNumber, state) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) {
    return null;
  }
  const indent = line.length - line.trimStart().length;
  if (/^\s*ports\s*:/.test(line)) {
    state.inPortsBlock = true;
    state.portsIndent = indent;
    return null;
  }
  if (state.inPortsBlock && indent <= state.portsIndent && !trimmed.startsWith('-')) {
    state.inPortsBlock = false;
    return null;
  }
  if (!state.inPortsBlock || !trimmed.startsWith('-')) {
    return null;
  }
  const mapping = trimmed
    .slice(1)
    .trim()
    .replaceAll(/^["']|["']$/g, '');
  return mapping.startsWith('127.0.0.1:')
    ? null
    : `docker-compose.yml:${lineNumber} port mapping "${mapping}" must bind explicitly to 127.0.0.1:.`;
}

export function validateComposeLoopbackPorts(repoRoot, composeContentOverride) {
  const composePath = path.join(repoRoot, 'infra', 'docker', 'docker-compose.yml');
  const content =
    composeContentOverride ??
    (fs.existsSync(composePath) ? fs.readFileSync(composePath, 'utf8') : null);
  if (content === null) {
    return ['Missing infra/docker/docker-compose.yml.'];
  }
  const state = { inPortsBlock: false, portsIndent: -1 };
  const errors = [];
  const lines = content.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    const err = scanComposePortLine(lines[idx], idx + 1, state);
    if (err) {
      errors.push(err);
    }
  }
  return errors;
}

export function validateRootDependenciesHygiene(repoRoot, rootPackageJsonOverride) {
  const pkgPath = path.join(repoRoot, 'package.json');
  const raw =
    rootPackageJsonOverride ?? (fs.existsSync(pkgPath) ? fs.readFileSync(pkgPath, 'utf8') : null);
  if (raw === null) {
    return ['Missing root package.json.'];
  }
  const pkg = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const rootDeps = Object.keys(pkg.dependencies ?? {});
  if (rootDeps.length > 0) {
    return [
      `Root package.json must not declare runtime dependencies (leaks into api.Dockerfile): ${rootDeps.join(', ')}.`,
    ];
  }
  return [];
}
