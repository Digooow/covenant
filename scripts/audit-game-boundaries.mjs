#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

const BOUNDARY_TARGETS = [
  'packages/shared/src',
  'apps/mcp/src',
  'apps/api/src',
  'apps/api/prisma/schema.prisma',
  'apps/web/src',
  'apps/web/e2e',
  'apps/web/public',
  'scripts',
  'infra',
  '.github',
  '.vscode',
  '.agents',
  '.claude',
  '.gemini',
  'docs',
  'AGENTS.md',
  'CLAUDE.md',
  'GEMINI.md',
  'README.md',
  'package.json',
  '.env.example',
  '.sonarcloud.properties',
  '.gitleaks.toml',
];

const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'coverage', '.angular', 'privado']);

const IGNORED_FILES = new Set(['scripts/audit-game-boundaries.mjs']);

const FORBIDDEN_IP_RE = new RegExp(
  [
    ['pok[eé]', '(?:dex|api|mon|ball|verse)'].join(''),
    [
      '(?:',
      [
        'kanto',
        'johto',
        'hoenn',
        'pallet',
        'pikachu',
        'charizard',
        'bulbasaur',
        'squirtle',
        'mewtwo',
        'holocron',
      ].join('|'),
      ')',
    ].join(''),
  ]
    .map((p) => (p.startsWith('pok') ? p : String.raw`\b${p}\b`))
    .join('|'),
  'i',
);

const LEGACY_TOKEN_RE = new RegExp(
  [
    ['-', '-pv-'].join(''),
    ['POKE', 'VERSE_'].join(''),
    ['Audit', 'Trainer'].join(''),
    String.raw`\bpv-[a-z]`,
  ].join('|'),
  'g',
);

const LEGACY_BACKGROUND_FILE_RE = /(?:floresta-sol|cidade-anime)/i;
const POKEBALL_FAVICON_COLORS_RE = /#dc2626[\s\S]*#f8fafc[\s\S]*#0f172a/i;

function isScannableFile(entryName) {
  return (
    /\.(?:ts|html|scss|css|svg|py|mjs|js|json|yml|yaml|prisma|md|toml|properties|example|Dockerfile)$/.test(
      entryName,
    ) || entryName.startsWith('.env')
  );
}

function auditPublicVisualBoundaries(violations) {
  const bgDir = path.join(REPO_ROOT, 'apps', 'web', 'public', 'assets', 'backgrounds');
  if (fs.existsSync(bgDir)) {
    for (const fileName of fs.readdirSync(bgDir)) {
      if (LEGACY_BACKGROUND_FILE_RE.test(fileName)) {
        violations.push(
          `apps/web/public/assets/backgrounds/${fileName}: legacy third-party IP background filename`,
        );
      }
    }
  }
  const faviconSvgPath = path.join(REPO_ROOT, 'apps', 'web', 'public', 'assets', 'favicon.svg');
  if (fs.existsSync(faviconSvgPath)) {
    const svgContent = fs.readFileSync(faviconSvgPath, 'utf8');
    if (POKEBALL_FAVICON_COLORS_RE.test(svgContent)) {
      violations.push(
        'apps/web/public/assets/favicon.svg: legacy third-party IP favicon motif detected',
      );
    }
  }
}

function collectTargetFiles(relPath, out = []) {
  const abs = path.join(REPO_ROOT, relPath);
  if (!fs.existsSync(abs)) {
    return out;
  }
  const stat = fs.statSync(abs);
  if (stat.isFile()) {
    if (!IGNORED_FILES.has(relPath)) {
      out.push({ relPath, abs });
    }
    return out;
  }
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) {
      continue;
    }
    const childRel = `${relPath}/${entry.name}`.replaceAll('\\', '/');
    if (IGNORED_FILES.has(childRel)) {
      continue;
    }
    if (
      childRel.startsWith('apps/web/public/assets/draco/') ||
      childRel.startsWith('apps/web/public/assets/havok/') ||
      childRel.startsWith('apps/web/public/assets/babylon-webgpu/') ||
      childRel.startsWith('apps/web/public/assets/ktx2/')
    ) {
      continue;
    }
    if (entry.isDirectory()) {
      collectTargetFiles(childRel, out);
    } else if (isScannableFile(entry.name)) {
      out.push({ relPath: childRel, abs: path.join(abs, entry.name) });
    }
  }
  return out;
}

export function auditGameBoundaries() {
  const files = BOUNDARY_TARGETS.flatMap((root) => collectTargetFiles(root));
  const violations = [];

  for (const file of files) {
    const content = fs.readFileSync(file.abs, 'utf8');
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (FORBIDDEN_IP_RE.test(line) || LEGACY_TOKEN_RE.test(line)) {
        violations.push(`${file.relPath}:${idx + 1}: ${line.trim()}`);
      }
      LEGACY_TOKEN_RE.lastIndex = 0;
    });
  }
  auditPublicVisualBoundaries(violations);

  return {
    filesScanned: files.length,
    violations,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = auditGameBoundaries();
  console.log(`[audit:boundaries] Escaneados ${report.filesScanned} arquivos do Covenant.`);
  console.log(
    `[audit:boundaries] Violações de fronteira / Anti-IP encontradas: ${report.violations.length}`,
  );
  for (const violation of report.violations) {
    console.log(`  - ${violation}`);
  }
  if (report.violations.length > 0) {
    process.exitCode = 1;
  }
}
