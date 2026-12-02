#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const MASTER_PATH = path.join(
  REPO_ROOT,
  'art-source',
  'backgrounds',
  'covenant-cidadela-costeira.master.png',
);
const OUTPUT_DIR = path.join(REPO_ROOT, 'apps', 'web', 'public', 'assets', 'backgrounds');

/** Variantes responsivas: retrato (celulares), compacta (tablet/LITE) e completa (desktop). */
const VARIANTS = [
  { file: 'covenant-cidadela-costeira-portrait.webp', filter: 'crop=720:1080:640:0', quality: 70 },
  { file: 'covenant-cidadela-costeira-1280.webp', filter: 'scale=1280:720:flags=lanczos', quality: 76 },
  { file: 'covenant-cidadela-costeira-1920.webp', filter: 'scale=1920:1080:flags=lanczos', quality: 80 },
];

export const BACKDROP_VARIANT_FILES = VARIANTS.map((variant) => variant.file);

function encodeVariant({ file, filter, quality }) {
  const target = path.join(OUTPUT_DIR, file);
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-i',
      MASTER_PATH,
      '-vf',
      filter,
      '-c:v',
      'libwebp',
      '-quality',
      String(quality),
      '-compression_level',
      '6',
      '-frames:v',
      '1',
      target,
    ],
    { stdio: 'inherit' },
  );
  const kib = (fs.statSync(target).size / 1024).toFixed(1);
  console.log(`[assets:backdrops] ${file}: ${kib} KiB`);
}

if (!fs.existsSync(MASTER_PATH)) {
  console.error(`[assets:backdrops] Master ausente: ${MASTER_PATH}`);
  process.exit(1);
}
fs.mkdirSync(OUTPUT_DIR, { recursive: true });
VARIANTS.forEach(encodeVariant);
