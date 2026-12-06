import fs from 'node:fs';
import path from 'node:path';
import { lineNumberAt } from './secrets-parity-checks.mjs';
import { checkHtmlParity } from './sonar-html-parity.mjs';
import {
  checkDockerfileParity,
  checkPythonParity,
  checkScssParity,
} from './sonar-style-parity.mjs';
import { checkTypeScriptParity } from './sonar-ts-parity.mjs';

export { lineNumberAt } from './secrets-parity-checks.mjs';
export { checkHtmlParity } from './sonar-html-parity.mjs';
export {
  checkDockerfileParity,
  checkPythonParity,
  checkScssParity,
} from './sonar-style-parity.mjs';
export { checkTypeScriptParity } from './sonar-ts-parity.mjs';

const SKIP_DIRS = new Set(['node_modules', 'dist', 'coverage', '.angular']);

export function formatParityFinding(finding) {
  return `[${finding.rule}] ${finding.file}:${finding.line} -> ${finding.message}`;
}

function isExcludedParityDir(rel) {
  return (
    rel.startsWith('apps/api/prisma/migrations') ||
    rel.startsWith('apps/web/public/assets/draco') ||
    rel.startsWith('apps/web/public/assets/havok')
  );
}

function isParityFileName(fileName) {
  return /\.(ts|js|mjs|html|scss|py)$/.test(fileName) || /(?:^|\.)Dockerfile$/i.test(fileName);
}

export function walkSourceFiles(repoRoot, dirPath, out = []) {
  if (!fs.existsSync(dirPath)) {
    return out;
  }
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) {
      continue;
    }
    const fullPath = path.join(dirPath, entry.name);
    const rel = path.relative(repoRoot, fullPath).replaceAll('\\', '/');
    if (entry.isDirectory()) {
      if (!isExcludedParityDir(rel)) {
        walkSourceFiles(repoRoot, fullPath, out);
      }
      continue;
    }
    if (isParityFileName(entry.name)) {
      out.push({ fullPath, rel });
    }
  }
  return out;
}

export const SUPPRESSION_MARKERS = Object.freeze({
  sonar: ['NO', 'SONAR'].join(''),
  javaAnnotation: ['Suppress', 'Warnings'].join(''),
  cpd: ['cpd', 'ignore'].join('-'),
});

const SUPPRESSION_REGEX_SOURCE = String.raw`\/\/\s*${SUPPRESSION_MARKERS.sonar}\b|@${SUPPRESSION_MARKERS.javaAnnotation}\b|\/\*\s*${SUPPRESSION_MARKERS.cpd}\b`;

export function checkSuppressionBypass(rel, content) {
  const findings = [];
  const suppressionRegex = new RegExp(SUPPRESSION_REGEX_SOURCE, 'gi');
  for (const m of content.matchAll(suppressionRegex)) {
    findings.push({
      rule: 'policy:no-suppression',
      file: rel,
      line: lineNumberAt(content, m.index ?? 0),
      message: 'Suppression markers (NOSONAR, SuppressWarnings, cpd-ignore) are forbidden.',
    });
  }
  return findings;
}

export function scanFileParity(rel, content) {
  const findings = checkSuppressionBypass(rel, content);
  if (rel.endsWith('.ts') || rel.endsWith('.js') || rel.endsWith('.mjs')) {
    findings.push(...checkTypeScriptParity(rel, content));
  } else if (rel.endsWith('.html')) {
    findings.push(...checkHtmlParity(rel, content));
  } else if (rel.endsWith('.scss')) {
    findings.push(...checkScssParity(rel, content));
  } else if (rel.endsWith('.py')) {
    findings.push(...checkPythonParity(rel, content));
  } else if (/(?:^|\/)[^/]*Dockerfile$/i.test(rel)) {
    findings.push(...checkDockerfileParity(rel, content));
  }
  return findings;
}

export function scanRepositoryParity(repoRoot, sources = ['apps', 'packages', 'scripts', 'infra']) {
  const files = sources.flatMap((src) => walkSourceFiles(repoRoot, path.join(repoRoot, src)));
  const findings = [];
  for (const file of files) {
    const content = fs.readFileSync(file.fullPath, 'utf8');
    findings.push(...scanFileParity(file.rel, content));
  }
  return { filesCount: files.length, findings };
}
