// Passos comuns para transformar um original do Tripo em um LOD web (.glb com Draco + WebP):
// tenta o Decimate com UV preservado no Blender e, se a topologia não deixar, reduz com
// gltfpack -sa e assa a textura (env_tree_tripo_optimize.py). Usado pelas árvores
// (rebuild-tripo-trees.mjs) e pelos lotes de vegetação (rebuild-tripo-vegetation.mjs).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const OPTIMIZE_PY = path.join(REPO_ROOT, 'scripts', 'blender', 'env_tree_tripo_optimize.py');
const GLTFPACK_CLI = path.join(REPO_ROOT, 'node_modules', 'gltfpack', 'cli.js');
const NEED_GLTFPACK_MARKER = 'PATH_A_RESULT:NEED_GLTFPACK';
const NO_LOW_MESH = 'none';
const BLENDER_MAX_BUFFER = 16 * 1024 * 1024;
const GLTFPACK_RATIO = Object.freeze({ first: [0.0005, 0.4], retry: [0.0004, 0.45] });
const TRIS_TOLERANCE = 0.25;

const clamp = (value, [min, max]) => Math.min(max, Math.max(min, value));

export function readGlbTriangleCount(glbPath) {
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
    { encoding: 'utf8', maxBuffer: BLENDER_MAX_BUFFER },
  );
}

function runGltfpack(srcPath, lowPath, ratio) {
  const cmdArgs = ['-i', srcPath, '-o', lowPath, '-si', ratio.toFixed(5), '-sa'];
  execFileSync(process.execPath, [GLTFPACK_CLI, ...cmdArgs], { stdio: 'pipe' });
}

function simplifyWithGltfpack(srcPath, tmpPath, srcTris, targetTris) {
  let ratio = clamp(targetTris / Math.max(1, srcTris), GLTFPACK_RATIO.first);
  runGltfpack(srcPath, tmpPath, ratio);
  const actual = readGlbTriangleCount(tmpPath);
  if (actual > 0 && Math.abs(actual - targetTris) > targetTris * TRIS_TOLERANCE) {
    ratio = clamp(ratio * (targetTris / actual), GLTFPACK_RATIO.retry);
    runGltfpack(srcPath, tmpPath, ratio);
  }
  return readGlbTriangleCount(tmpPath);
}

/**
 * Gera um LOD. `lod` = { srcPath, outPath, directTris, packTris, texSize, webpQuality, label }.
 */
export function buildTripoLod(blenderExe, tmpDir, lod) {
  const textureArgs = [String(lod.texSize), NO_LOW_MESH, String(lod.webpQuality)];
  fs.mkdirSync(path.dirname(lod.outPath), { recursive: true });
  const directOut = runBlenderOptimize(blenderExe, [
    lod.srcPath,
    lod.outPath,
    String(lod.directTris),
    ...textureArgs,
  ]);
  if (!directOut.includes(NEED_GLTFPACK_MARKER)) {
    const finalTris = readGlbTriangleCount(lod.outPath);
    console.log(`[OK direct] ${lod.label}: ${finalTris} tris (${lod.texSize}px)`);
    return;
  }
  const tmpLow = path.join(tmpDir, `${path.basename(lod.outPath, '.glb')}-low.glb`);
  const srcTris = readGlbTriangleCount(lod.srcPath);
  const lowTris = simplifyWithGltfpack(lod.srcPath, tmpLow, srcTris, lod.packTris);
  runBlenderOptimize(blenderExe, [
    lod.srcPath,
    lod.outPath,
    String(lod.packTris),
    String(lod.texSize),
    tmpLow,
    String(lod.webpQuality),
  ]);
  fs.rmSync(tmpLow, { force: true });
  console.log(`[OK emit]   ${lod.label}: ${lowTris} tris (${lod.texSize}px)`);
}
