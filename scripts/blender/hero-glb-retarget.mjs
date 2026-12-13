import fs from 'node:fs';

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const COMP_INT16 = 5122;
const COMP_FLOAT32 = 5126;
const INT16_MAX = 32767;

export function parseGlb(filePath) {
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

export function writeGlb(filePath, gltf, bin) {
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

export function readFloatVec(gltf, bin, accessorIndex, width) {
  const accessor = gltf.accessors[accessorIndex];
  if (accessor.componentType !== COMP_FLOAT32) throw new Error('Esperado Float32 no accessor');
  const base = accessorOffset(gltf, accessorIndex);
  const rows = [];
  for (let i = 0; i < accessor.count; i += 1) {
    const row = [];
    for (let k = 0; k < width; k += 1) row.push(bin.readFloatLE(base + (i * width + k) * 4));
    rows.push(width === 1 ? row[0] : row);
  }
  return rows;
}

export function writeFloatVec(gltf, bin, accessorIndex, rows, width) {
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

export function readQuats(gltf, bin, accessorIndex) {
  const accessor = gltf.accessors[accessorIndex];
  const base = accessorOffset(gltf, accessorIndex);
  const quats = [];
  if (accessor.componentType === COMP_FLOAT32) {
    for (let i = 0; i < accessor.count; i += 1) {
      quats.push(qNorm([0, 1, 2, 3].map((k) => bin.readFloatLE(base + (i * 4 + k) * 4))));
    }
    return quats;
  }
  if (accessor.componentType !== COMP_INT16) throw new Error('Esperado Int16 ou Float32');
  for (let i = 0; i < accessor.count; i += 1) {
    const off = base + i * 8;
    quats.push(qNorm([0, 1, 2, 3].map((k) => bin.readInt16LE(off + k * 2) / INT16_MAX)));
  }
  return quats;
}

export function qNorm(q) {
  const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

export function qConj(q) {
  return [-q[0], -q[1], -q[2], q[3]];
}

export function qMul(a, b) {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function qRot(q, v) {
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

export function qSlerp(a, b, t) {
  let target = b;
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (dot < 0) {
    dot = -dot;
    target = target.map((v) => -v);
  }
  if (dot > 0.9995) return qNorm(a.map((v, i) => v + (target[i] - v) * t));
  const theta0 = Math.acos(Math.min(1, dot));
  const theta = theta0 * t;
  const s0 = Math.cos(theta) - (dot * Math.sin(theta)) / Math.sin(theta0);
  const s1 = Math.sin(theta) / Math.sin(theta0);
  return qNorm(a.map((v, i) => s0 * v + s1 * target[i]));
}

export function qFromAxisAngle(axis, rad) {
  const s = Math.sin(rad * 0.5);
  return qNorm([axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(rad * 0.5)]);
}

function appendBufferAccessor(gltf, binChunks, currentBytes, payload, meta) {
  const pad = (4 - (currentBytes.value % 4)) % 4;
  if (pad > 0) {
    binChunks.push(Buffer.alloc(pad, 0));
    currentBytes.value += pad;
  }
  const viewIdx = gltf.bufferViews.length;
  gltf.bufferViews.push({ buffer: 0, byteOffset: currentBytes.value, byteLength: payload.length });
  binChunks.push(payload);
  currentBytes.value += payload.length;
  const accIdx = gltf.accessors.length;
  gltf.accessors.push({ bufferView: viewIdx, ...meta });
  return accIdx;
}

export function appendFloatAccessor(gltf, binChunks, currentBytes, rows, width, type) {
  const buf = Buffer.alloc(rows.length * width * 4);
  const min = Array.from({ length: width }, () => Number.POSITIVE_INFINITY);
  const max = Array.from({ length: width }, () => Number.NEGATIVE_INFINITY);
  for (let i = 0; i < rows.length; i += 1) {
    const row = width === 1 ? [rows[i]] : rows[i];
    for (let k = 0; k < width; k += 1) {
      const val = row[k];
      buf.writeFloatLE(val, (i * width + k) * 4);
      if (val < min[k]) min[k] = val;
      if (val > max[k]) max[k] = val;
    }
  }
  return appendBufferAccessor(gltf, binChunks, currentBytes, buf, {
    componentType: COMP_FLOAT32,
    count: rows.length,
    type,
    ...(type === 'SCALAR' ? { min, max } : {}),
  });
}

export function appendQuatAccessor(gltf, binChunks, currentBytes, quats) {
  const buf = Buffer.alloc(quats.length * 4 * 4);
  for (let i = 0; i < quats.length; i += 1) {
    const q = qNorm(quats[i]);
    for (let k = 0; k < 4; k += 1) buf.writeFloatLE(q[k], (i * 4 + k) * 4);
  }
  return appendBufferAccessor(gltf, binChunks, currentBytes, buf, {
    componentType: COMP_FLOAT32,
    count: quats.length,
    type: 'VEC4',
  });
}

export function buildParentMap(gltf) {
  const parent = new Map();
  gltf.nodes.forEach((node, idx) => {
    for (const child of node.children ?? []) parent.set(child, idx);
  });
  return parent;
}

export function worldRotationsAt(gltf, parentMap, localRotOverrides) {
  const cache = new Map();
  const resolve = (idx) => {
    if (cache.has(idx)) return cache.get(idx);
    const local = localRotOverrides.get(idx) ?? gltf.nodes[idx]?.rotation ?? [0, 0, 0, 1];
    const pIdx = parentMap.get(idx);
    const world = pIdx === undefined ? qNorm(local) : qNorm(qMul(resolve(pIdx), local));
    cache.set(idx, world);
    return world;
  };
  gltf.nodes.forEach((_, idx) => resolve(idx));
  return cache;
}

export function worldPositionsAt(gltf, parentMap, localRotOverrides, localTransOverrides) {
  const cache = new Map();
  const resolve = (idx) => {
    if (cache.has(idx)) return cache.get(idx);
    const node = gltf.nodes[idx] ?? {};
    const t = localTransOverrides.get(idx) ?? node.translation ?? [0, 0, 0];
    const r = localRotOverrides.get(idx) ?? node.rotation ?? [0, 0, 0, 1];
    const s = node.scale ?? [1, 1, 1];
    const pIdx = parentMap.get(idx);
    if (pIdx === undefined) {
      const res = { t, r: qNorm(r), s };
      cache.set(idx, res);
      return res;
    }
    const p = resolve(pIdx);
    const rotated = qRot(p.r, [t[0] * p.s[0], t[1] * p.s[1], t[2] * p.s[2]]);
    const res = {
      t: [p.t[0] + rotated[0], p.t[1] + rotated[1], p.t[2] + rotated[2]],
      r: qNorm(qMul(p.r, r)),
      s: [p.s[0] * s[0], p.s[1] * s[1], p.s[2] * s[2]],
    };
    cache.set(idx, res);
    return res;
  };
  gltf.nodes.forEach((_, idx) => resolve(idx));
  return cache;
}

export function readAnimOverridesAtFrame(gltf, bin, anim, frameIdx) {
  const rots = new Map();
  const trans = new Map();
  for (const ch of anim.channels) {
    const sampler = anim.samplers[ch.sampler];
    if (ch.target.path === 'rotation') {
      const rows = readQuats(gltf, bin, sampler.output);
      rots.set(ch.target.node, rows[Math.min(frameIdx, rows.length - 1)]);
    } else if (ch.target.path === 'translation') {
      const rows = readFloatVec(gltf, bin, sampler.output, 3);
      trans.set(ch.target.node, rows[Math.min(frameIdx, rows.length - 1)]);
    }
  }
  return { rots, trans };
}
