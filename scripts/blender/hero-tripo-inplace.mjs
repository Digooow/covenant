// Converte clipes de animação de um herói GLB do Tripo AI para execução in-place (sem root motion
// horizontal no Hip) e recorta/fecha o ciclo de corrida sem alterar a malha Draco nem texturas WebP.
// Uso: node scripts/blender/hero-tripo-inplace.mjs <entrada.glb> <saida.glb>
import fs from 'node:fs';

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const COMP_INT16 = 5122;
const COMP_FLOAT32 = 5126;
const INT16_MAX = 32767;
const RUN_CROP_START = 12;
const RUN_CROP_END_INCLUSIVE = 31;
const BLEND_FRAMES_ROT = 4;
const BLEND_FRAMES_POS = 3;

function parseGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.readUInt32LE(0) !== GLB_MAGIC) throw new Error(`GLB inválido: ${filePath}`);
  const jsonLen = buf.readUInt32LE(12);
  if (buf.readUInt32LE(16) !== CHUNK_JSON) throw new Error('Chunk JSON ausente no GLB');
  const jsonStart = 20;
  const binHeader = jsonStart + jsonLen;
  const binLen = buf.readUInt32LE(binHeader);
  if (buf.readUInt32LE(binHeader + 4) !== CHUNK_BIN) throw new Error('Chunk BIN ausente no GLB');
  const gltf = JSON.parse(buf.subarray(jsonStart, jsonStart + jsonLen).toString('utf8'));
  const bin = Buffer.from(buf.subarray(binHeader + 8, binHeader + 8 + binLen));
  return { gltf, bin };
}

function writeGlb(filePath, gltf, bin) {
  const rawJson = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (rawJson.length % 4)) % 4;
  const jsonChunk = Buffer.concat([rawJson, Buffer.alloc(jsonPad, 0x20)]);
  const binPad = (4 - (bin.length % 4)) % 4;
  const binChunk = Buffer.concat([bin, Buffer.alloc(binPad, 0x00)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(GLB_MAGIC, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + binChunk.length, 8);
  const jHead = Buffer.alloc(8);
  jHead.writeUInt32LE(jsonChunk.length, 0);
  jHead.writeUInt32LE(CHUNK_JSON, 4);
  const bHead = Buffer.alloc(8);
  bHead.writeUInt32LE(binChunk.length, 0);
  bHead.writeUInt32LE(CHUNK_BIN, 4);
  fs.writeFileSync(filePath, Buffer.concat([header, jHead, jsonChunk, bHead, binChunk]));
}

function accessorOffset(gltf, accessorIndex) {
  const accessor = gltf.accessors[accessorIndex];
  const view = gltf.bufferViews[accessor.bufferView];
  return (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
}

function readFloatVec(gltf, bin, accessorIndex, width) {
  const accessor = gltf.accessors[accessorIndex];
  if (accessor.componentType !== COMP_FLOAT32) throw new Error('Esperado Float32 no accessor');
  const base = accessorOffset(gltf, accessorIndex);
  const rows = [];
  for (let i = 0; i < accessor.count; i += 1) {
    const row = [];
    for (let k = 0; k < width; k += 1) {
      row.push(bin.readFloatLE(base + (i * width + k) * 4));
    }
    rows.push(width === 1 ? row[0] : row);
  }
  return rows;
}

function writeFloatVec(gltf, bin, accessorIndex, rows, width) {
  const accessor = gltf.accessors[accessorIndex];
  accessor.count = rows.length;
  const base = accessorOffset(gltf, accessorIndex);
  const min = Array.from({ length: width }, () => Number.POSITIVE_INFINITY);
  const max = Array.from({ length: width }, () => Number.NEGATIVE_INFINITY);
  for (let i = 0; i < rows.length; i += 1) {
    const row = width === 1 ? [rows[i]] : rows[i];
    for (let k = 0; k < width; k += 1) {
      const val = row[k];
      bin.writeFloatLE(val, base + (i * width + k) * 4);
      if (val < min[k]) min[k] = val;
      if (val > max[k]) max[k] = val;
    }
  }
  accessor.min = min;
  accessor.max = max;
}

function readInt16Quats(gltf, bin, accessorIndex) {
  const accessor = gltf.accessors[accessorIndex];
  if (accessor.componentType !== COMP_INT16) throw new Error('Esperado Int16 no accessor');
  const base = accessorOffset(gltf, accessorIndex);
  const quats = [];
  for (let i = 0; i < accessor.count; i += 1) {
    const off = base + i * 8;
    const raw = [0, 1, 2, 3].map((k) => bin.readInt16LE(off + k * 2) / INT16_MAX);
    quats.push(qNorm(raw));
  }
  return quats;
}

function writeInt16Quats(gltf, bin, accessorIndex, quats) {
  const accessor = gltf.accessors[accessorIndex];
  accessor.count = quats.length;
  const base = accessorOffset(gltf, accessorIndex);
  for (let i = 0; i < quats.length; i += 1) {
    const off = base + i * 8;
    for (let k = 0; k < 4; k += 1) {
      const clamped = Math.max(-1, Math.min(1, quats[i][k]));
      bin.writeInt16LE(Math.round(clamped * INT16_MAX), off + k * 2);
    }
  }
}

function qNorm(q) {
  const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

function qConj(q) {
  return [-q[0], -q[1], -q[2], q[3]];
}

function qMul(a, b) {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

function qRot(q, v) {
  const [qx, qy, qz, qw] = q;
  const [vx, vy, vz] = v;
  const uvx = qy * vz - qz * vy;
  const uvy = qz * vx - qx * vz;
  const uvz = qx * vy - qy * vx;
  const uuvx = qy * uvz - qz * uvy;
  const uuvy = qz * uvx - qx * uvz;
  const uuvz = qx * uvy - qy * uvx;
  return [vx + 2 * (qw * uvx + uuvx), vy + 2 * (qw * uvy + uuvy), vz + 2 * (qw * uvz + uuvz)];
}

function qDot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
}

function qSlerp(a, b, t) {
  let target = b;
  let dot = qDot(a, target);
  if (dot < 0) {
    dot = -dot;
    target = target.map((v) => -v);
  }
  if (dot > 0.9995) {
    return qNorm(a.map((v, i) => v + (target[i] - v) * t));
  }
  const theta0 = Math.acos(Math.min(1, dot));
  const theta = theta0 * t;
  const sinTheta = Math.sin(theta);
  const sinTheta0 = Math.sin(theta0);
  const s0 = Math.cos(theta) - (dot * sinTheta) / sinTheta0;
  const s1 = sinTheta / sinTheta0;
  return qNorm(a.map((v, i) => s0 * v + s1 * target[i]));
}

function makeQuatLoopSeamless(quats) {
  if (quats.length <= BLEND_FRAMES_ROT) return quats;
  const seq = quats.map((q) => [...q]);
  for (let i = 1; i < seq.length; i += 1) {
    if (qDot(seq[i - 1], seq[i]) < 0) seq[i] = seq[i].map((v) => -v);
  }
  let delta = qMul(seq[0], qConj(seq.at(-1)));
  if (delta[3] < 0) delta = delta.map((v) => -v);
  const identity = [0, 0, 0, 1];
  for (let offset = 0; offset < BLEND_FRAMES_ROT; offset += 1) {
    const idx = seq.length - BLEND_FRAMES_ROT + offset;
    const weight = (offset + 1) / BLEND_FRAMES_ROT;
    seq[idx] = qNorm(qMul(qSlerp(identity, delta, weight), seq[idx]));
  }
  return seq;
}

function stripHorizontalMotion(pointsArm, times, makeLoop) {
  const n = pointsArm.length;
  const spanT = Math.max(times[n - 1] - times[0], 1e-6);
  const driftX = pointsArm[n - 1][0] - pointsArm[0][0];
  const driftZ = pointsArm[n - 1][2] - pointsArm[0][2];
  const detrended = pointsArm.map((p, i) => {
    const u = (times[i] - times[0]) / spanT;
    return [p[0] - u * driftX, p[1], p[2] - u * driftZ];
  });
  const meanX = detrended.reduce((acc, p) => acc + p[0], 0) / n;
  const meanZ = detrended.reduce((acc, p) => acc + p[2], 0) / n;
  const centered = detrended.map((p) => [p[0] - meanX, p[1], p[2] - meanZ]);
  if (makeLoop && n > BLEND_FRAMES_POS) {
    for (let offset = 0; offset < BLEND_FRAMES_POS; offset += 1) {
      const idx = n - BLEND_FRAMES_POS + offset;
      const w = (offset + 1) / BLEND_FRAMES_POS;
      centered[idx] = centered[idx].map((v, axis) => v + (centered[0][axis] - v) * w);
    }
  }
  return centered;
}

function cropRange(rows, accessorCount) {
  if (accessorCount > RUN_CROP_END_INCLUSIVE + 1 && accessorCount < 45) {
    return rows.slice(RUN_CROP_START, RUN_CROP_END_INCLUSIVE + 1);
  }
  return rows;
}

function fixHipTranslation(gltf, bin, sampler, boneRoot, isRun) {
  const rawCount = gltf.accessors[sampler.input].count;
  let times = readFloatVec(gltf, bin, sampler.input, 1);
  let locs = readFloatVec(gltf, bin, sampler.output, 3);
  if (isRun) {
    times = cropRange(times, rawCount);
    locs = cropRange(locs, rawCount);
  }
  const pArm = locs.map((v) => {
    const rotated = qRot(boneRoot.rotation, v);
    return [
      boneRoot.translation[0] + rotated[0],
      boneRoot.translation[1] + rotated[1],
      boneRoot.translation[2] + rotated[2],
    ];
  });
  const inPlace = stripHorizontalMotion(pArm, times, isRun);
  const qInv = qConj(boneRoot.rotation);
  const fixedLoc = inPlace.map((p) =>
    qRot(qInv, [
      p[0] - boneRoot.translation[0],
      p[1] - boneRoot.translation[1],
      p[2] - boneRoot.translation[2],
    ]),
  );
  writeFloatVec(gltf, bin, sampler.output, fixedLoc, 3);
}

function processAnimation(gltf, bin, anim, boneRoot, hipIdx) {
  const uniqueInputs = new Set();
  const isRun = anim.name === 'run';
  for (const ch of anim.channels) {
    const sampler = anim.samplers[ch.sampler];
    uniqueInputs.add(sampler.input);
    const outAcc = gltf.accessors[sampler.output];
    const rawCount = gltf.accessors[sampler.input].count;
    if (ch.target.path === 'rotation' && outAcc.count > 1) {
      let quats = readInt16Quats(gltf, bin, sampler.output);
      if (isRun) quats = makeQuatLoopSeamless(cropRange(quats, rawCount));
      writeInt16Quats(gltf, bin, sampler.output, quats);
    }
    if (ch.target.node === hipIdx && ch.target.path === 'translation') {
      fixHipTranslation(gltf, bin, sampler, boneRoot, isRun);
    }
  }
  for (const inputIdx of uniqueInputs) {
    const rawCount = gltf.accessors[inputIdx].count;
    let times = readFloatVec(gltf, bin, inputIdx, 1);
    if (isRun) times = cropRange(times, rawCount);
    const t0 = times[0] ?? 0;
    writeFloatVec(
      gltf,
      bin,
      inputIdx,
      times.map((t) => Math.max(0, t - t0)),
      1,
    );
  }
}

function main() {
  const [, , srcPath, outPath] = process.argv;
  if (!srcPath || !outPath) {
    throw new Error('Uso: node scripts/blender/hero-tripo-inplace.mjs <entrada.glb> <saida.glb>');
  }
  const { gltf, bin } = parseGlb(srcPath);
  const boneRoot = gltf.nodes.find((n) => n.name === 'BoneRoot');
  const hipIdx = gltf.nodes.findIndex((n) => n.name === 'Hip');
  if (!boneRoot || hipIdx < 0) throw new Error('Nós BoneRoot/Hip não encontrados no herói');
  for (const anim of gltf.animations ?? []) {
    processAnimation(gltf, bin, anim, boneRoot, hipIdx);
  }
  writeGlb(outPath, gltf, bin);
  console.log(`Herói in-place salvo em: ${outPath}`);
}

main();
