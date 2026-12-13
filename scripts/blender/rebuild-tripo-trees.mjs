// Regera os 42 GLBs das 14 árvores originais do Tripo AI em art-source/tripo-arvores/v1/
// usando pipeline híbrido fiel (Decimate com UV preservado quando topologia permite, ou
// gltfpack -sa + bake Cycles EMIT sem sombra + transferência de normais do original).
// Uso: node scripts/blender/rebuild-tripo-trees.mjs [filtro-especie]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findExecutable } from '../resolve-executable.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const SRC_DIR = path.join(REPO_ROOT, 'art-source', 'tripo-arvores', 'v1');
const OUT_DIR = path.join(
  REPO_ROOT,
  'apps',
  'web',
  'public',
  'assets',
  'game',
  'models',
  'env',
  'arvores',
);
const OPTIMIZE_PY = path.join(REPO_ROOT, 'scripts', 'blender', 'env_tree_tripo_optimize.py');
const GLTFPACK_CLI = path.join(REPO_ROOT, 'node_modules', 'gltfpack', 'cli.js');
const NEED_GLTFPACK_MARKER = 'PATH_A_RESULT:NEED_GLTFPACK';

const TIERS = [
  { name: 'ultra', directTris: 14000, packTris: 14000, texSize: 1024, webpQuality: 92 },
  { name: 'balanced', directTris: 6500, packTris: 6500, texSize: 1024, webpQuality: 88 },
  { name: 'lite', directTris: 2400, packTris: 2400, texSize: 512, webpQuality: 84 },
];

const SPECIES = [
  '00-carvalho',
  '01-jovem-fino',
  '02-muda',
  '03-retorcido',
  '04-raizes',
  '05-bordo-misto',
  '06-ipe-amarelo',
  '07-ipe-roxo',
  '08-cerejeira',
  '09-betula',
  '10-pinheiro',
  '11-salgueiro',
  '12-acacia',
  '13-gigante',
];

function readGlbTriangleCount(glbPath) {
  const buf = fs.readFileSync(glbPath);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const accessors = gltf.accessors ?? [];
  let tris = 0;
  for (const mesh of gltf.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      const idx = typeof prim.indices === 'number' ? prim.indices : prim.attributes?.POSITION;
      const count = typeof idx === 'number' ? (accessors[idx]?.count ?? 0) : 0;
      tris += Math.floor(count / 3);
    }
  }
  return tris;
}

function runBlenderOptimize(blenderExe, args) {
  return execFileSync(
    blenderExe,
    [
      '--background',
      '--factory-startup',
      '--python-exit-code',
      '1',
      '--python',
      OPTIMIZE_PY,
      '--',
      ...args,
    ],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
}

function runGltfpack(srcPath, lowPath, ratio) {
  const cmdArgs = ['-i', srcPath, '-o', lowPath, '-si', ratio.toFixed(5), '-sa'];
  execFileSync(process.execPath, [GLTFPACK_CLI, ...cmdArgs], { stdio: 'pipe' });
}

function simplifyWithGltfpack(srcPath, tmpPath, srcTris, targetTris) {
  let ratio = Math.min(0.4, Math.max(0.0005, targetTris / Math.max(1, srcTris)));
  runGltfpack(srcPath, tmpPath, ratio);
  const actual = readGlbTriangleCount(tmpPath);
  if (actual > 0 && Math.abs(actual - targetTris) > targetTris * 0.25) {
    ratio = Math.min(0.45, Math.max(0.0004, ratio * (targetTris / actual)));
    runGltfpack(srcPath, tmpPath, ratio);
  }
  return readGlbTriangleCount(tmpPath);
}

function buildOneTree(blenderExe, tmpDir, entry, tier) {
  const slug = entry.replace(/^\d+-/, '');
  const srcPath = path.join(SRC_DIR, `${entry}.glb`);
  const outPath = path.join(OUT_DIR, `env_arvore_${slug}-${tier.name}.glb`);
  const srcTris = readGlbTriangleCount(srcPath);
  const directOut = runBlenderOptimize(blenderExe, [
    srcPath,
    outPath,
    String(tier.directTris),
    String(tier.texSize),
    'none',
    String(tier.webpQuality),
  ]);
  if (!directOut.includes(NEED_GLTFPACK_MARKER)) {
    const finalTris = readGlbTriangleCount(outPath);
    console.log(`[OK direct] ${slug}-${tier.name}: ${finalTris} tris (${tier.texSize}px)`);
    return;
  }
  const tmpLow = path.join(tmpDir, `${slug}-${tier.name}-low.glb`);
  const lowTris = simplifyWithGltfpack(srcPath, tmpLow, srcTris, tier.packTris);
  runBlenderOptimize(blenderExe, [
    srcPath,
    outPath,
    String(tier.packTris),
    String(tier.texSize),
    tmpLow,
    String(tier.webpQuality),
  ]);
  fs.rmSync(tmpLow, { force: true });
  console.log(`[OK emit]   ${slug}-${tier.name}: ${lowTris} tris (${tier.texSize}px)`);
}

function main() {
  const filter = process.argv[2] ?? '';
  const blenderExe = findExecutable('blender');
  if (!blenderExe) throw new Error('Blender não encontrado.');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'covenant-trees-'));
  try {
    const list = filter ? SPECIES.filter((s) => s.includes(filter)) : SPECIES;
    for (const entry of list) {
      for (const tier of TIERS) {
        buildOneTree(blenderExe, tmpDir, entry, tier);
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
