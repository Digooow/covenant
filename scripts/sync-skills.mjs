#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const SOURCE_SKILLS_DIR = path.join('.agents', 'skills');
const TARGET_SKILLS_DIRS = [path.join('.claude', 'skills'), path.join('.gemini', 'skills')];
const IGNORED_ENTRIES = new Set(['__pycache__']);

function isIgnoredEntry(name) {
  return IGNORED_ENTRIES.has(name) || name.endsWith('.pyc');
}

function listRelativeFiles(rootDir, currentDir = rootDir, out = []) {
  if (!fs.existsSync(currentDir)) {
    return out;
  }
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    if (isIgnoredEntry(entry.name)) {
      continue;
    }
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      listRelativeFiles(rootDir, fullPath, out);
      continue;
    }
    out.push(path.relative(rootDir, fullPath).replaceAll('\\', '/'));
  }
  return out.sort((a, b) => a.localeCompare(b));
}

export function diffSkillTrees(repoRoot, targetRelDir) {
  const sourceRoot = path.join(repoRoot, SOURCE_SKILLS_DIR);
  const targetRoot = path.join(repoRoot, targetRelDir);
  const sourceFiles = listRelativeFiles(sourceRoot);
  const targetFiles = new Set(listRelativeFiles(targetRoot));
  const drifts = [];

  for (const rel of sourceFiles) {
    const targetPath = path.join(targetRoot, rel);
    if (!targetFiles.has(rel)) {
      drifts.push({ kind: 'missing', target: targetRelDir, file: rel });
      continue;
    }
    targetFiles.delete(rel);
    const sourceBuf = fs.readFileSync(path.join(sourceRoot, rel));
    const targetBuf = fs.readFileSync(targetPath);
    if (!sourceBuf.equals(targetBuf)) {
      drifts.push({ kind: 'modified', target: targetRelDir, file: rel });
    }
  }
  for (const extra of targetFiles) {
    drifts.push({ kind: 'extra', target: targetRelDir, file: extra });
  }
  return drifts;
}

export function syncSkillTrees(repoRoot = REPO_ROOT) {
  const sourceRoot = path.join(repoRoot, SOURCE_SKILLS_DIR);
  const sourceFiles = listRelativeFiles(sourceRoot);
  let copied = 0;
  let removed = 0;

  for (const targetRelDir of TARGET_SKILLS_DIRS) {
    const targetRoot = path.join(repoRoot, targetRelDir);
    const drifts = diffSkillTrees(repoRoot, targetRelDir);
    for (const drift of drifts) {
      const targetPath = path.join(targetRoot, drift.file);
      if (drift.kind === 'extra') {
        fs.rmSync(targetPath, { force: true });
        removed += 1;
        continue;
      }
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.copyFileSync(path.join(sourceRoot, drift.file), targetPath);
      copied += 1;
    }
  }
  return { sourceFilesCount: sourceFiles.length, copied, removed };
}

function runCli() {
  const checkOnly = process.argv.includes('--check');
  if (!checkOnly) {
    const summary = syncSkillTrees(REPO_ROOT);
    console.log(
      `[sync-skills] Synced ${summary.sourceFilesCount} files (copied=${summary.copied}, removed=${summary.removed}).`,
    );
    return;
  }
  const drifts = TARGET_SKILLS_DIRS.flatMap((target) => diffSkillTrees(REPO_ROOT, target));
  if (drifts.length > 0) {
    console.error(`[sync-skills] DRIFT detected (${drifts.length} differences):`);
    for (const drift of drifts.slice(0, 20)) {
      console.error(`  - [${drift.kind}] ${drift.target}/${drift.file}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log('[sync-skills] PASSED: .agents/skills, .claude/skills and .gemini/skills match.');
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  runCli();
}
