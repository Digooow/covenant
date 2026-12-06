#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { resolveExecutable } from './resolve-executable.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const BACKGROUNDS_MASTER_DIR = path.join(REPO_ROOT, 'art-source', 'backgrounds');
const OUTPUT_DIR = path.join(REPO_ROOT, 'apps', 'web', 'public', 'assets', 'backgrounds');

const BACKDROP_MASTERS = [
  {
    master: 'covenant-cidadela-costeira.master.png',
    slug: 'covenant-cidadela-costeira',
    optional: false,
  },
  { master: 'bg-title-4k.png', slug: 'covenant-title', optional: true },
  { master: 'bg-portal-4k.png', slug: 'covenant-portal', optional: true },
  { master: 'bg-character-creation-4k.png', slug: 'covenant-character-creation', optional: true },
  { master: 'bg-hud-4k.png', slug: 'covenant-hud', optional: true },
  { master: 'bg-account-4k.png', slug: 'covenant-account', optional: true },
];

/** Variantes responsivas: retrato (celulares), compacta (tablet/LITE) e completa (desktop). */
const VARIANT_SPECS = [
  {
    suffix: 'portrait.webp',
    filter: 'scale=-2:1080:flags=lanczos,crop=720:1080:(iw-720)/2:0',
    quality: 72,
  },
  { suffix: '1280.webp', filter: 'scale=1280:720:flags=lanczos', quality: 78 },
  { suffix: '1920.webp', filter: 'scale=1920:1080:flags=lanczos', quality: 82 },
];

export const BACKDROP_VARIANT_FILES = BACKDROP_MASTERS.flatMap(({ slug }) =>
  VARIANT_SPECS.map(({ suffix }) => `${slug}-${suffix}`),
);

function encodeVariant(masterPath, { file, filter, quality }) {
  const target = path.join(OUTPUT_DIR, file);
  const ffmpegBin = resolveExecutable('ffmpeg', 'Executavel ffmpeg nao encontrado no sistema.');
  execFileSync(
    ffmpegBin,
    [
      '-y',
      '-loglevel',
      'error',
      '-i',
      masterPath,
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

fs.mkdirSync(OUTPUT_DIR, { recursive: true });
for (const entry of BACKDROP_MASTERS) {
  const masterPath = path.join(BACKGROUNDS_MASTER_DIR, entry.master);
  if (!fs.existsSync(masterPath)) {
    if (!entry.optional) {
      console.error(`[assets:backdrops] Master ausente: ${masterPath}`);
      process.exit(1);
    }
    continue;
  }
  for (const spec of VARIANT_SPECS) {
    encodeVariant(masterPath, {
      file: `${entry.slug}-${spec.suffix}`,
      filter: spec.filter,
      quality: spec.quality,
    });
  }
}
