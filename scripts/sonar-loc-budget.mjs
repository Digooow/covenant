#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { findExecutable } from './resolve-executable.mjs';
import { isCpdExcluded } from './sonar-cpd-parity.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const PROPERTIES_FILE = '.sonarcloud.properties';

export const SONAR_FREE_PLAN_LOC_LIMIT = 50_000;
export const SONAR_LOC_BUDGET = 49_600;
export const SONAR_PRIVATE_PLAN_ENV = 'SONAR_ENFORCE_LOC_BUDGET';
const GIT_LS_FILES_MAX_BUFFER = 16 * 1024 * 1024;

const BLOCK_COMMENT_SYNTAX = {
  cStyle: { open: '/*', close: '*/', line: '//' },
  markup: { open: '<!--', close: '-->', line: null },
  hash: { open: null, close: null, line: '#' },
};

const LANGUAGE_BY_EXTENSION = new Map([
  ...['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs', 'css', 'scss', 'less', 'json'].map(
    (ext) => [ext, BLOCK_COMMENT_SYNTAX.cStyle],
  ),
  ...['html', 'xml'].map((ext) => [ext, BLOCK_COMMENT_SYNTAX.markup]),
  ...['py', 'yml', 'yaml'].map((ext) => [ext, BLOCK_COMMENT_SYNTAX.hash]),
]);

function splitCsv(value) {
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export function parseSonarScope(content) {
  const entries = new Map();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    const separator = line.indexOf('=');
    if (!line || line.startsWith('#') || separator === -1) {
      continue;
    }
    entries.set(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
  }
  return {
    sources: splitCsv(entries.get('sonar.sources') ?? ''),
    exclusions: splitCsv(entries.get('sonar.exclusions') ?? ''),
    testInclusions: splitCsv(entries.get('sonar.test.inclusions') ?? ''),
  };
}

function languageFor(rel) {
  const extension = path.extname(rel).slice(1).toLowerCase();
  return LANGUAGE_BY_EXTENSION.get(extension) ?? null;
}

export function countCodeLines(content, syntax) {
  let insideBlock = false;
  let total = 0;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (insideBlock) {
      insideBlock = !line.includes(syntax.close);
      continue;
    }
    if (!line || (syntax.line && line.startsWith(syntax.line))) {
      continue;
    }
    if (syntax.open && line.startsWith(syntax.open)) {
      insideBlock = !line.includes(syntax.close, syntax.open.length);
      continue;
    }
    total += 1;
  }
  return total;
}

function matchesAny(rel, patterns) {
  return patterns.length > 0 && isCpdExcluded(rel, patterns);
}

export function isCountedMainFile(rel, scope) {
  const inSources = scope.sources.some((source) => rel.startsWith(`${source}/`));
  if (!inSources || !languageFor(rel)) {
    return false;
  }
  return !matchesAny(rel, scope.exclusions) && !matchesAny(rel, scope.testInclusions);
}

function listTrackedFiles(repoRoot) {
  const gitBin = findExecutable('git');
  if (!gitBin) {
    throw new Error('[sonar-loc] git não encontrado para listar os arquivos versionados.');
  }
  const output = execFileSync(gitBin, ['ls-files', '-z'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: GIT_LS_FILES_MAX_BUFFER,
  });
  return output.split('\0').filter((rel) => rel.length > 0);
}

export function estimateSonarLinesOfCode(repoRoot = REPO_ROOT) {
  const scope = parseSonarScope(fs.readFileSync(path.join(repoRoot, PROPERTIES_FILE), 'utf8'));
  const totalsByLanguage = new Map();
  let total = 0;
  for (const rel of listTrackedFiles(repoRoot)) {
    const fullPath = path.join(repoRoot, rel);
    if (!isCountedMainFile(rel, scope) || !fs.existsSync(fullPath)) {
      continue;
    }
    const lines = countCodeLines(fs.readFileSync(fullPath, 'utf8'), languageFor(rel));
    const extension = path.extname(rel).slice(1).toLowerCase();
    totalsByLanguage.set(extension, (totalsByLanguage.get(extension) ?? 0) + lines);
    total += lines;
  }
  return { total, totalsByLanguage };
}

export function evaluateSonarLocBudget(total, options = {}) {
  const enforce = options.enforce ?? false;
  const budget = options.budget ?? SONAR_LOC_BUDGET;
  const exceeded = total > budget;
  return {
    total,
    budget,
    enforce,
    ok: !enforce || !exceeded,
    exceeded,
  };
}

function runCli() {
  const { total, totalsByLanguage } = estimateSonarLinesOfCode();
  const enforce = process.env[SONAR_PRIVATE_PLAN_ENV] === 'true';
  const result = evaluateSonarLocBudget(total, { enforce });
  const breakdown = [...totalsByLanguage.entries()]
    .sort((left, right) => right[1] - left[1])
    .map(([extension, lines]) => `${extension}=${lines}`)
    .join(' ');
  const modeLabel = enforce
    ? `orçamento privado=${result.budget}`
    : `repositório público — sem teto de ${SONAR_FREE_PLAN_LOC_LIMIT} LOC no SonarCloud Free`;
  console.log(
    `[sonar-loc] Estimativa de linhas de código analisadas: ${total} (${breakdown}; ${modeLabel})`,
  );
  if (!result.ok) {
    console.error(
      `[sonar-loc] Acima do orçamento privado de ${result.budget} linhas (limite Free privado: ${SONAR_FREE_PLAN_LOC_LIMIT}).`,
    );
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runCli();
}
