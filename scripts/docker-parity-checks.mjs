import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LIFECYCLE_HOOKS = ['preinstall', 'install', 'postinstall', 'prepare'];
const MAX_DOCKER_RUN_LINE_LENGTH = 120;

const DOCKERFILE_INSTRUCTIONS = new Set([
  'ADD',
  'ARG',
  'CMD',
  'COPY',
  'ENTRYPOINT',
  'ENV',
  'EXPOSE',
  'FROM',
  'HEALTHCHECK',
  'LABEL',
  'MAINTAINER',
  'ONBUILD',
  'RUN',
  'SHELL',
  'STOPSIGNAL',
  'USER',
  'VOLUME',
  'WORKDIR',
]);

export function trimEdgeSlashes(value) {
  let start = 0;
  let end = value.length;
  while (start < end && value[start] === '/') {
    start += 1;
  }
  while (end > start && value[end - 1] === '/') {
    end -= 1;
  }
  return value.slice(start, end);
}

export function normalizeCopySourcePath(rawPath) {
  let clean = rawPath.replaceAll('\\', '/');
  if (clean.startsWith('./')) {
    clean = clean.slice(2);
  }
  return trimEdgeSlashes(clean);
}

function globToRegExp(glob) {
  const cleaned = trimEdgeSlashes(glob);
  let regexStr = '^';
  let i = 0;
  while (i < cleaned.length) {
    if (cleaned.startsWith('**/', i)) {
      regexStr += '(?:.+/)?';
      i += 3;
    } else if (cleaned.startsWith('**', i)) {
      regexStr += '.*';
      i += 2;
    } else if (cleaned[i] === '*') {
      regexStr += '[^/]*';
      i += 1;
    } else {
      regexStr += cleaned[i].replaceAll(/[.+?^${}()|[\]\\]/g, String.raw`\$&`);
      i += 1;
    }
  }
  regexStr += '(?:/.*)?$';
  return new RegExp(regexStr);
}

function parseDockerignore(repoRoot) {
  const ignorePath = path.join(repoRoot, '.dockerignore');
  if (!fs.existsSync(ignorePath)) {
    return [];
  }
  const rules = [];
  for (const rawLine of fs.readFileSync(ignorePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const negated = line.startsWith('!');
    const pattern = negated ? line.slice(1).trim() : line;
    if (pattern) {
      rules.push({ negated, regex: globToRegExp(pattern) });
    }
  }
  return rules;
}

function isDockerIgnored(rel, rules) {
  const normalized = trimEdgeSlashes(rel.replaceAll('\\', '/'));
  let ignored = false;
  for (const rule of rules) {
    if (rule.regex.test(normalized)) {
      ignored = !rule.negated;
    }
  }
  return ignored;
}

function parseCopyInstruction(rest) {
  const tokens = rest.split(/\s+/).filter(Boolean);
  let fromStage = '';
  const positional = [];
  for (const token of tokens) {
    if (token.startsWith('--from=')) {
      fromStage = token.slice('--from='.length);
    } else if (!token.startsWith('--')) {
      positional.push(token);
    }
  }
  const dest = positional.at(-1) ?? '';
  const sources = positional.slice(0, -1);
  return { fromStage, sources, dest };
}

export function findUnknownDockerfileInstructions(dockerfileContent) {
  const folded = dockerfileContent.replaceAll(/\\\r?\n/g, ' ');
  const errors = [];
  for (const rawLine of folded.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const instruction = line.split(/\s/, 1)[0].toUpperCase();
    if (!DOCKERFILE_INSTRUCTIONS.has(instruction)) {
      errors.push(`api.Dockerfile has a line that is not a Dockerfile instruction: "${line}"`);
    }
  }
  return errors;
}

export function findLongDockerfileRunLines(
  dockerfileContent,
  maxLength = MAX_DOCKER_RUN_LINE_LENGTH,
) {
  const lines = dockerfileContent.split(/\r?\n/);
  const violations = [];
  let inRunInstruction = false;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i] ?? '';
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const startsRun = /^RUN\b/i.test(trimmed);
    const activeRun = startsRun || inRunInstruction;
    if (activeRun && rawLine.length > maxLength) {
      violations.push({
        line: i + 1,
        length: rawLine.length,
        maxLength,
      });
    }
    inRunInstruction = activeRun && trimmed.endsWith('\\');
  }

  return violations;
}

function applyStageInstruction(current, instruction, rest) {
  if (instruction === 'COPY') {
    current.copies.push(parseCopyInstruction(rest));
  } else if (instruction === 'RUN') {
    current.runs.push({ command: rest, copyIndex: current.copies.length });
  } else if (instruction === 'USER') {
    current.user = rest;
  } else if (instruction === 'HEALTHCHECK') {
    current.healthcheck = rest;
  } else if (instruction === 'ENV') {
    current.envs.push(rest);
  }
}

export function parseDockerfileStages(dockerfileContent) {
  const folded = dockerfileContent.replaceAll(/\\\r?\n/g, ' ');
  const stages = [];
  let current = null;

  for (const rawLine of folded.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const spaceIdx = line.search(/\s/);
    const instruction = (spaceIdx === -1 ? line : line.slice(0, spaceIdx)).toUpperCase();
    const rest = spaceIdx === -1 ? '' : line.slice(spaceIdx).trim();

    if (instruction === 'FROM') {
      const asMatch = /\bAS\s+(\S+)/i.exec(rest);
      current = {
        name: asMatch?.[1] ?? `stage-${stages.length}`,
        base: rest,
        copies: [],
        runs: [],
        user: '',
        healthcheck: '',
        envs: [],
      };
      stages.push(current);
      continue;
    }
    if (current) {
      applyStageInstruction(current, instruction, rest);
    }
  }

  return stages;
}

function copyIntoSimDir(repoRoot, srcRaw, destRaw, simDir, packageJsonOverride) {
  const cleanSrc = normalizeCopySourcePath(srcRaw);
  const absSrc = path.join(repoRoot, cleanSrc);
  const cleanDest = destRaw.startsWith('./') ? destRaw.slice(2) : destRaw;
  const destIsDir = destRaw === '.' || destRaw === './' || destRaw.endsWith('/');

  if (fs.statSync(absSrc).isDirectory()) {
    const targetDir = cleanDest ? path.join(simDir, cleanDest) : simDir;
    fs.mkdirSync(path.dirname(targetDir), { recursive: true });
    fs.cpSync(absSrc, targetDir, { recursive: true });
    return;
  }

  const targetFile = destIsDir
    ? path.join(simDir, cleanDest, path.basename(cleanSrc))
    : path.join(simDir, cleanDest);
  fs.mkdirSync(path.dirname(targetFile), { recursive: true });

  if (cleanSrc === 'package.json' && packageJsonOverride) {
    fs.writeFileSync(targetFile, JSON.stringify(packageJsonOverride, null, 2), 'utf8');
    return;
  }
  fs.copyFileSync(absSrc, targetFile);
}

export function findRunnerBundledNpmError(runs) {
  const removesBundledNpm = runs.some((runEntry) =>
    runEntry.command.includes('rm -rf /usr/local/lib/node_modules/npm'),
  );
  return removesBundledNpm
    ? null
    : 'api.Dockerfile runner stage must remove the base image bundled npm (Trivy CRITICAL cross-spawn CVE-2026-137199).';
}

function simulateStageNpmLifecycle(repoRoot, stage, runEntry, packageJsonOverride) {
  const simDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cov-docker-sim-'));
  const stageErrors = [];
  try {
    const activeCopies = stage.copies
      .slice(0, runEntry.copyIndex)
      .filter((entry) => !entry.fromStage);
    for (const copyEntry of activeCopies) {
      for (const src of copyEntry.sources) {
        copyIntoSimDir(repoRoot, src, copyEntry.dest, simDir, packageJsonOverride);
      }
    }

    const pkgPath = path.join(simDir, 'package.json');
    if (!fs.existsSync(pkgPath)) {
      stageErrors.push(`Docker stage "${stage.name}" runs npm ci without root package.json.`);
      return stageErrors;
    }

    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const scripts = pkg.scripts ?? {};
    for (const hook of LIFECYCLE_HOOKS) {
      const cmd = scripts[hook];
      if (!cmd) {
        continue;
      }
      const res = spawnSync(cmd, {
        cwd: simDir,
        shell: true,
        encoding: 'utf8',
      });
      if (res.status !== 0) {
        const errSnippet = (res.stderr || res.stdout || '').trim().slice(0, 240);
        stageErrors.push(
          `Docker stage "${stage.name}" failed root lifecycle hook "${hook}" (exit=${res.status}): ${errSnippet}`,
        );
      }
    }
  } finally {
    fs.rmSync(simDir, { recursive: true, force: true });
  }
  return stageErrors;
}

function validateRunnerStage(runner, errors) {
  if (!runner) {
    return;
  }
  if (runner.user.trim() !== 'node') {
    errors.push(`api.Dockerfile runner stage must set USER node (got "${runner.user}").`);
  }
  if (!runner.envs.some((env) => env.includes('NODE_ENV=production'))) {
    errors.push('api.Dockerfile runner stage must set ENV NODE_ENV=production.');
  }
  if (!runner.healthcheck) {
    errors.push('api.Dockerfile runner stage must declare HEALTHCHECK.');
  }
  const bundledNpmError = findRunnerBundledNpmError(runner.runs);
  if (bundledNpmError) {
    errors.push(bundledNpmError);
  }
}

function validateStageCopyEntries(repoRoot, stage, ignoreRules, errors) {
  for (const copyEntry of stage.copies) {
    if (copyEntry.fromStage) {
      continue;
    }
    for (const src of copyEntry.sources) {
      const cleanSrc = normalizeCopySourcePath(src);
      if (!fs.existsSync(path.join(repoRoot, cleanSrc))) {
        errors.push(`api.Dockerfile stage "${stage.name}" COPY source not found: ${src}`);
      } else if (isDockerIgnored(cleanSrc, ignoreRules)) {
        errors.push(
          `api.Dockerfile stage "${stage.name}" COPY source is ignored by .dockerignore: ${src}`,
        );
      }
    }
  }
}

function validateStageRunEntries(repoRoot, stage, packageJsonOverride, errors) {
  for (const runEntry of stage.runs) {
    if (/npm\s+ci\b/.test(runEntry.command) && runEntry.command.includes('--ignore-scripts')) {
      errors.push(`api.Dockerfile stage "${stage.name}" must not pass --ignore-scripts to npm ci.`);
    }
    if (
      /npm\s+ci\b/.test(runEntry.command) &&
      runEntry.command.includes('--include-workspace-root')
    ) {
      errors.push(...simulateStageNpmLifecycle(repoRoot, stage, runEntry, packageJsonOverride));
    }
  }
}

function validateStageEntries(repoRoot, stage, ignoreRules, packageJsonOverride, errors) {
  validateStageCopyEntries(repoRoot, stage, ignoreRules, errors);
  validateStageRunEntries(repoRoot, stage, packageJsonOverride, errors);
}

export function validateApiDockerfileBuildContext(repoRoot, options = {}) {
  const dockerfilePath = path.join(repoRoot, 'infra', 'docker', 'api.Dockerfile');
  if (!fs.existsSync(dockerfilePath)) {
    return ['Missing infra/docker/api.Dockerfile.'];
  }

  const dockerfileText = fs.readFileSync(dockerfilePath, 'utf8');
  const stages = parseDockerfileStages(dockerfileText);
  const ignoreRules = parseDockerignore(repoRoot);
  const errors = [];

  for (const requiredStage of ['builder', 'prod-deps', 'runner']) {
    if (!stages.some((stage) => stage.name === requiredStage)) {
      errors.push(`api.Dockerfile missing required stage "${requiredStage}".`);
    }
  }

  validateRunnerStage(
    stages.find((stage) => stage.name === 'runner'),
    errors,
  );
  errors.push(...findUnknownDockerfileInstructions(dockerfileText));

  for (const longLine of findLongDockerfileRunLines(dockerfileText)) {
    errors.push(
      `[docker:S7020] api.Dockerfile:${longLine.line} RUN line length ${longLine.length} > ${longLine.maxLength}; split with backslash continuations.`,
    );
  }

  for (const stage of stages) {
    validateStageEntries(repoRoot, stage, ignoreRules, options.packageJsonOverride, errors);
  }

  return errors;
}
