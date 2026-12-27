#!/usr/bin/env node
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  applyConvertedGlb,
  collectGlbImageJobs,
  walkGlbFiles,
} from './convert-assets-ktx2.glb.mjs';
import { findExecutable } from './resolve-executable.mjs';

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const GAME_ASSETS_DIR = path.join(REPO_ROOT, 'apps', 'web', 'public', 'assets', 'game');
const BACKUP_DIR = path.join(REPO_ROOT, 'art-source', 'pre-ktx2-backup');
const ENV_MODELS_DIR = path.join(GAME_ASSETS_DIR, 'models', 'env');

const FLIPPED_ATLAS_FILES = [
  'textures/env/tex_env_arvores_impostor.webp',
  'textures/env/tex_env_folhagem_atlas.webp',
  'textures/env/tex_env_arvore-folhas_atlas.webp',
  'textures/env/tex_env_arvore-casca_carvalho.webp',
  'textures/env/tex_env_arvore-casca_ipe.webp',
  'models/env/plantas/cartazes-plantas.webp',
];

const KTX2_BASE_ARGS = [
  '--t2',
  '--encode',
  'uastc',
  '--uastc_quality',
  '2',
  '--uastc_rdo_l',
  '1.5',
  '--zcmp',
  '18',
  '--genmipmap',
  '--target_type',
  'RGBA',
];

function listTerrainWebpFiles() {
  const liveDir = path.join(GAME_ASSETS_DIR, 'textures', 'terrain');
  const liveFiles = fs.existsSync(liveDir)
    ? fs.readdirSync(liveDir).filter((name) => name.endsWith('.webp'))
    : [];
  if (liveFiles.length > 0) return liveFiles.map((name) => `textures/terrain/${name}`);
  const backupDir = path.join(BACKUP_DIR, 'textures', 'terrain');
  if (!fs.existsSync(backupDir)) return [];
  return fs
    .readdirSync(backupDir)
    .filter((name) => name.endsWith('.webp'))
    .map((name) => `textures/terrain/${name}`);
}

function resolveToktxBin() {
  const fromEnv = process.env['TOKTX_BIN']?.trim();
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  const fromPath = findExecutable('toktx');
  if (fromPath) return fromPath;
  const winDefault = String.raw`C:\Program Files\KTX-Software\bin\toktx.exe`;
  if (fs.existsSync(winDefault)) return winDefault;
  throw new Error('Executavel toktx nao encontrado. Defina TOKTX_BIN ou instale KTX-Software.');
}

function loadSharp() {
  const req = createRequire(import.meta.url);
  const fromEnv = process.env['SHARP_MODULE']?.trim();
  return req(fromEnv || 'sharp');
}

function backupOriginal(relPath) {
  const src = path.join(GAME_ASSETS_DIR, relPath);
  const dst = path.join(BACKUP_DIR, relPath);
  if (!fs.existsSync(src) || fs.existsSync(dst)) return;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function roundUp4(value) {
  return Math.max(4, Math.ceil(value / 4) * 4);
}

async function encodeImageToKtx2(inputBuffer, options) {
  const { toktxBin, sharp, tmpDir, oetf, flipY, tag } = options;
  const id = `${tag}-${crypto.randomBytes(6).toString('hex')}`;
  const pngPath = path.join(tmpDir, `${id}.png`);
  const ktxPath = path.join(tmpDir, `${id}.ktx2`);
  try {
    let pipe = sharp(inputBuffer);
    const meta = await pipe.metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    const targetW = roundUp4(width);
    const targetH = roundUp4(height);
    if (targetW !== width || targetH !== height) {
      pipe = pipe.resize(targetW, targetH, { fit: 'fill' });
    }
    if (flipY) pipe = pipe.flip();
    await pipe.ensureAlpha().png().toFile(pngPath);
    const args = [...KTX2_BASE_ARGS, '--assign_oetf', oetf, ktxPath, pngPath];
    await execFileAsync(toktxBin, args);
    return fs.readFileSync(ktxPath);
  } finally {
    fs.rmSync(pngPath, { force: true });
    fs.rmSync(ktxPath, { force: true });
  }
}

async function runPool(items, concurrency, worker) {
  let index = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    const runNext = async () => {
      const current = index;
      index += 1;
      if (current >= items.length) return;
      await worker(items[current], current);
      await runNext();
    };
    await runNext();
  });
  await Promise.all(runners);
}

async function convertStandaloneTextures(ctx, files, config) {
  await runPool(files, ctx.concurrency, async (relPath, i) => {
    backupOriginal(relPath);
    const srcPath = path.join(BACKUP_DIR, relPath);
    const dstPath = path.join(GAME_ASSETS_DIR, relPath.replace(/\.webp$/i, '.ktx2'));
    const ktxBuf = await encodeImageToKtx2(fs.readFileSync(srcPath), {
      ...ctx,
      oetf: config.oetf,
      flipY: config.flipY,
      tag: `${config.label}-${i}`,
    });
    fs.writeFileSync(dstPath, ktxBuf);
    const webpPath = path.join(GAME_ASSETS_DIR, relPath);
    if (ctx.removeWebp && fs.existsSync(webpPath)) fs.rmSync(webpPath);
  });
}

async function convertEnvGlbs(ctx) {
  const glbFiles = walkGlbFiles(ENV_MODELS_DIR);
  for (const file of glbFiles) {
    backupOriginal(path.relative(GAME_ASSETS_DIR, file).replaceAll('\\', '/'));
  }
  const cache = new Map();
  const { parsed, jobs } = collectGlbImageJobs(glbFiles, GAME_ASSETS_DIR, BACKUP_DIR, cache);
  console.log(`Convertendo ${jobs.length} imagens unicas de ${glbFiles.length} GLBs...`);
  let done = 0;
  await runPool(jobs, ctx.concurrency, async (job, i) => {
    const ktxBuf = await encodeImageToKtx2(job.raw, {
      ...ctx,
      oetf: job.oetf,
      flipY: false,
      tag: `glb-${i}`,
    });
    cache.set(job.key, ktxBuf);
    done += 1;
    if (done % 25 === 0 || done === jobs.length) console.log(`  ${done}/${jobs.length}`);
  });
  for (const entry of parsed) applyConvertedGlb(entry, cache);
}

async function main() {
  const removeWebp = !process.argv.slice(2).includes('--keep-webp');
  const concurrency = Math.max(1, Math.min(8, os.cpus().length - 2));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-ktx2-'));
  const ctx = {
    toktxBin: resolveToktxBin(),
    sharp: loadSharp(),
    tmpDir,
    concurrency,
    removeWebp,
  };
  try {
    const terrainFiles = listTerrainWebpFiles();
    console.log(`Convertendo terreno (${terrainFiles.length} arquivos, linear, sem flip)...`);
    await convertStandaloneTextures(ctx, terrainFiles, {
      oetf: 'linear',
      flipY: false,
      label: 'terrain',
    });
    console.log(`Convertendo atlas 2D (${FLIPPED_ATLAS_FILES.length} arquivos, srgb, flipY)...`);
    await convertStandaloneTextures(ctx, FLIPPED_ATLAS_FILES, {
      oetf: 'srgb',
      flipY: true,
      label: 'atlas',
    });
    await convertEnvGlbs(ctx);
    console.log('Conversao KTX2 concluida.');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

await main();
