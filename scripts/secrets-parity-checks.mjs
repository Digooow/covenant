import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { findExecutable } from './resolve-executable.mjs';

const SECRET_SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'coverage',
  '.angular',
  '.cache',
  'playwright-report',
  'test-results',
]);

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.webp',
  '.jpg',
  '.jpeg',
  '.gif',
  '.ico',
  '.woff',
  '.woff2',
  '.wasm',
  '.glb',
  '.gltf',
  '.mp3',
  '.ogg',
  '.wav',
  '.pdf',
  '.zip',
]);

const SECRET_RULES = [
  {
    id: 'private-key',
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g,
  },
  {
    id: 'github-pat',
    regex: /\b(?:ghp_[A-Za-z0-9]{36}|gho_[A-Za-z0-9]{36}|github_pat_\w{22,})\b/g,
  },
  { id: 'aws-access-key', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { id: 'google-api-key', regex: /\bAIza[\w-]{35}\b/g },
  { id: 'resend-api-key', regex: /\bre_\w{24,}\b/g },
  { id: 'sonar-token', regex: /\b(?:sqp|squ|sqa)_[a-f0-9]{32,}\b/g },
  { id: 'slack-token', regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g },
];

const POSTGRES_URI_REGEX =
  /\bpostgres(?:ql)?:\/\/([^:@/\s'"`]{1,64}):([^@\s'"`]{1,128})@([^:/\s'"`?]{1,128})/g;
// Aproximação local da regra `generic-api-key` do Gitleaks: nome com cara de
// credencial recebendo um valor literal de alta entropia. Valores com palavras
// (stopwords do Gitleaks) ou estrutura de caminho/slug não contam.
const QUOTED_LITERAL_REGEX = /['"`]([\w.=+/~-]{10,150})['"`]/g;
const CREDENTIAL_NAME_REGEX = /access|auth|api|credential|creds|key|passwd|password|secret|token/i;
const ASSIGNMENT_OPERATORS = ['=>', ':=', ':', '='];
const IDENTIFIER_CHAR_REGEX = /[\w.-]/;
const GENERIC_SECRET_MIN_ENTROPY = 3.5;
const GENERIC_SECRET_STOPWORDS_REGEX =
  /password|secret|token|plain|test|mock|fake|example|valid|correct|expired|missing/i;
const SLUG_SEPARATOR_REGEX = /[-_/.]/;
const WORD_PREFIX_REGEX = /^[a-z]{3}/i;
const BENIGN_URI_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const BENIGN_URI_PASSWORDS = new Set(['mock', 'pass', 'password', 'ci_ephemeral_password']);
const DEFAULT_ALLOWLIST = { paths: [], regexes: [] };

export function lineNumberAt(content, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (content.codePointAt(i) === 10) {
      line += 1;
    }
  }
  return line;
}

function extractTomlArrayStrings(sectionText, key) {
  const blockMatch = new RegExp(String.raw`${key}\s*=\s*\[([\s\S]*?)\]`).exec(sectionText);
  if (!blockMatch?.[1]) {
    return [];
  }
  const values = [];
  for (const match of blockMatch[1].matchAll(/'''([\s\S]*?)'''/g)) {
    if (match[1]) {
      values.push(new RegExp(match[1]));
    }
  }
  return values;
}

export function parseGitleaksAllowlist(repoRoot) {
  const tomlPath = path.join(repoRoot, '.gitleaks.toml');
  if (!fs.existsSync(tomlPath)) {
    return { paths: [], regexes: [] };
  }
  const content = fs.readFileSync(tomlPath, 'utf8');
  return {
    paths: extractTomlArrayStrings(content, 'paths'),
    regexes: extractTomlArrayStrings(content, 'regexes'),
  };
}

function isAllowedMatch(token, lineText, allowlist) {
  if (allowlist.regexes.some((allowed) => allowed.test(token))) {
    return true;
  }
  return lineText.includes('gitleaks:allow');
}

function isBenignPostgresUri(password, host) {
  if (password.startsWith('${') || password.startsWith('TROQUE_')) {
    return true;
  }
  if (BENIGN_URI_HOSTS.has(host.toLowerCase())) {
    return true;
  }
  return BENIGN_URI_PASSWORDS.has(password.toLowerCase());
}

function shannonEntropy(value) {
  const counts = new Map();
  for (const char of value) {
    counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const probability = count / value.length;
    entropy -= probability * Math.log2(probability);
  }
  return entropy;
}

function hasWordStructure(value) {
  const parts = value.split(SLUG_SEPARATOR_REGEX);
  return parts.length > 1 && parts.some((part) => WORD_PREFIX_REGEX.test(part));
}

function looksLikeGenericSecret(value) {
  return (
    shannonEntropy(value) >= GENERIC_SECRET_MIN_ENTROPY &&
    /\d/.test(value) &&
    /[a-z]/i.test(value) &&
    !GENERIC_SECRET_STOPWORDS_REGEX.test(value) &&
    !hasWordStructure(value)
  );
}

// Nome à esquerda do literal: `nome = '...'`, `'nome': '...'`, `nome := "..."`.
function assignedName(prefix) {
  let rest = prefix.trimEnd();
  const operator = ASSIGNMENT_OPERATORS.find((candidate) => rest.endsWith(candidate));
  if (!operator) {
    return '';
  }
  rest = rest.slice(0, -operator.length).trimEnd();
  if (rest.endsWith("'") || rest.endsWith('"')) {
    rest = rest.slice(0, -1);
  }
  let start = rest.length;
  while (start > 0 && IDENTIFIER_CHAR_REGEX.test(rest[start - 1])) {
    start -= 1;
  }
  return rest.slice(start);
}

function scanGenericSecretAssignments(normalized, lines, allowlist) {
  const findings = [];
  lines.forEach((lineText, index) => {
    for (const match of lineText.matchAll(QUOTED_LITERAL_REGEX)) {
      const value = match[1] ?? '';
      const name = assignedName(lineText.slice(0, match.index ?? 0));
      if (
        CREDENTIAL_NAME_REGEX.test(name) &&
        looksLikeGenericSecret(value) &&
        !isAllowedMatch(value, lineText, allowlist)
      ) {
        findings.push({ rule: 'generic-api-key', file: normalized, line: index + 1 });
      }
    }
  });
  return findings;
}

function scanPostgresUriSecrets(normalized, content, lines, allowlist) {
  const findings = [];
  const regex = new RegExp(POSTGRES_URI_REGEX.source, POSTGRES_URI_REGEX.flags);
  for (const match of content.matchAll(regex)) {
    const token = match[0] ?? '';
    const password = match[2] ?? '';
    const host = match[3] ?? '';
    const line = lineNumberAt(content, match.index ?? 0);
    const lineText = lines[line - 1] ?? '';
    if (isBenignPostgresUri(password, host) || isAllowedMatch(token, lineText, allowlist)) {
      continue;
    }
    findings.push({ rule: 'postgres-uri-secret', file: normalized, line });
  }
  return findings;
}

export function scanSecretsContent(rel, content, allowlist = DEFAULT_ALLOWLIST) {
  const normalized = rel.replaceAll('\\', '/');
  if (allowlist.paths.some((pattern) => pattern.test(normalized))) {
    return [];
  }
  const lines = content.split(/\r?\n/);
  const findings = [];

  for (const rule of SECRET_RULES) {
    const regex = new RegExp(rule.regex.source, rule.regex.flags);
    for (const match of content.matchAll(regex)) {
      const token = match[0] ?? '';
      const line = lineNumberAt(content, match.index ?? 0);
      const lineText = lines[line - 1] ?? '';
      if (!isAllowedMatch(token, lineText, allowlist)) {
        findings.push({ rule: rule.id, file: normalized, line });
      }
    }
  }

  findings.push(
    ...scanPostgresUriSecrets(normalized, content, lines, allowlist),
    ...scanGenericSecretAssignments(normalized, lines, allowlist),
  );
  return findings;
}

function isScannableFile(repoRoot, rel) {
  const segments = rel.split('/');
  if (segments.some((seg) => SECRET_SKIP_DIRS.has(seg))) {
    return false;
  }
  if (path.basename(rel) === 'package-lock.json') {
    return false;
  }
  const ext = path.extname(rel).toLowerCase();
  if (BINARY_EXTENSIONS.has(ext)) {
    return false;
  }
  const fullPath = path.join(repoRoot, rel);
  return fs.existsSync(fullPath) && fs.statSync(fullPath).isFile();
}

function walkRepoFiles(repoRoot, dirPath, out = []) {
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (SECRET_SKIP_DIRS.has(entry.name)) {
      continue;
    }
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkRepoFiles(repoRoot, fullPath, out);
      continue;
    }
    const rel = path.relative(repoRoot, fullPath).replaceAll('\\', '/');
    if (isScannableFile(repoRoot, rel)) {
      out.push({ fullPath, rel });
    }
  }
  return out;
}

function listGitTrackedRepoFiles(repoRoot) {
  const gitBinary = findExecutable('git');
  if (!gitBinary || !fs.existsSync(path.join(repoRoot, '.git'))) {
    return null;
  }
  try {
    const raw = execFileSync(
      gitBinary,
      ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
      { cwd: repoRoot, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    );
    return raw
      .split('\0')
      .filter(Boolean)
      .map((relRaw) => relRaw.replaceAll('\\', '/'))
      .filter((rel) => isScannableFile(repoRoot, rel))
      .map((rel) => ({ fullPath: path.join(repoRoot, rel), rel }));
  } catch {
    return null;
  }
}

export function scanRepositorySecrets(repoRoot) {
  const allowlist = parseGitleaksAllowlist(repoRoot);
  const files = listGitTrackedRepoFiles(repoRoot) ?? walkRepoFiles(repoRoot, repoRoot);
  const findings = [];
  for (const file of files) {
    const content = fs.readFileSync(file.fullPath, 'utf8');
    findings.push(...scanSecretsContent(file.rel, content, allowlist));
  }
  return { filesCount: files.length, findings };
}
