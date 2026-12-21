import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CHANGE_MODE, resolveChangedAreas } from './ci-changed-areas.mjs';
import { findExecutable } from './resolve-executable.mjs';

const DOCS_ONLY_STAGES = new Set([
  'audit:secrets',
  'audit:boundaries',
  'audit:sonar:loc',
  'skills:check',
]);
const ALWAYS_NON_DOCS_STAGES = new Set([
  'audit:secrets',
  'audit:boundaries',
  'audit:sonar:loc',
  'skills:check',
  'format:check',
  'audit:duplication',
  'test:quality-gates',
]);
const SHARED_STAGES = new Set([
  'build:shared',
  'typecheck:shared',
  'lint:shared',
  'test:unit:shared',
]);
const MCP_STAGES = new Set(['build:mcp', 'typecheck:mcp', 'lint:mcp', 'test:unit:mcp']);
const API_STAGES = new Set([
  'typecheck:api',
  'lint:api',
  'test:unit:api',
  'test:e2e:api',
  'build:api',
]);
const WEB_STAGES = new Set([
  'typecheck:web',
  'lint:web',
  'test:unit:web',
  'build:web',
  'test:e2e:web',
]);

function isDocPath(filePath) {
  return (
    filePath.startsWith('docs/') ||
    filePath.startsWith('.agents/') ||
    filePath.startsWith('.claude/') ||
    filePath.startsWith('.gemini/') ||
    filePath.endsWith('.md')
  );
}

function shouldRunPushStage(stage, flags) {
  if (flags.docsOnly) {
    return DOCS_ONLY_STAGES.has(stage);
  }
  if (ALWAYS_NON_DOCS_STAGES.has(stage)) {
    return true;
  }
  if (stage === 'audit:deps') {
    return flags.depsChanged;
  }
  if (stage === 'audit:prisma') {
    return flags.prismaChanged || flags.areas.api;
  }
  if (stage === 'lint:scripts') {
    return flags.scriptsChanged;
  }
  if (SHARED_STAGES.has(stage)) {
    return flags.areas.api || flags.areas.web;
  }
  if (MCP_STAGES.has(stage) || API_STAGES.has(stage)) {
    return flags.areas.api;
  }
  if (stage === 'audit:docker') {
    return flags.hasApiRuntime || flags.dockerChanged;
  }
  if (WEB_STAGES.has(stage)) {
    return flags.areas.web;
  }
  if (stage === 'audit:ui') {
    return flags.hasWebRuntime;
  }
  return true;
}

export function filterPushWavesForFiles(waves, changedFiles) {
  if (!Array.isArray(changedFiles) || changedFiles.length === 0) {
    return waves;
  }
  const normalized = changedFiles.map((file) => file.replaceAll('\\', '/'));
  const areas = resolveChangedAreas(normalized, CHANGE_MODE.CI);
  const codeFiles = normalized.filter((file) => !isDocPath(file));
  const codeDeployAreas =
    codeFiles.length > 0
      ? resolveChangedAreas(codeFiles, CHANGE_MODE.DEPLOY)
      : { api: false, web: false };
  const depsChanged = normalized.some(
    (file) =>
      file === 'package.json' || file === 'package-lock.json' || file.endsWith('/package.json'),
  );
  const prismaChanged = normalized.some((file) => file.startsWith('apps/api/prisma/'));
  const scriptsChanged = normalized.some(
    (file) =>
      file.startsWith('scripts/') || file.startsWith('.github/') || file.startsWith('infra/'),
  );
  const dockerChanged = normalized.some((file) => file.startsWith('infra/docker/'));
  const flags = {
    areas,
    depsChanged,
    prismaChanged,
    scriptsChanged,
    dockerChanged,
    hasApiRuntime: codeDeployAreas.api,
    hasWebRuntime: codeDeployAreas.web,
    docsOnly: !areas.api && !areas.web && !depsChanged && !scriptsChanged,
  };
  return waves
    .map((wave) => wave.filter((stage) => shouldRunPushStage(stage, flags)))
    .filter((wave) => wave.length > 0);
}

export function getChangedFilesForPush(repoRoot) {
  if (!fs.existsSync(path.join(repoRoot, '.git'))) {
    return [];
  }
  const gitBin = findExecutable('git');
  if (!gitBin) {
    return [];
  }
  for (const ref of ['@{u}...HEAD', 'origin/main...HEAD']) {
    try {
      const output = execFileSync(gitBin, ['diff', '--name-only', ref], {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const files = output
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      if (files.length > 0) {
        return files;
      }
    } catch {
      // Upstream ref may not exist locally; try next candidate or fall back to full suite.
    }
  }
  return [];
}
