import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

export function align4(buffer, padByte) {
  const rem = buffer.length % 4;
  if (rem === 0) return buffer;
  return Buffer.concat([buffer, Buffer.alloc(4 - rem, padByte)]);
}

export function walkGlbFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkGlbFiles(full));
    else if (entry.name.endsWith('.glb')) results.push(full);
  }
  return results.sort((a, b) => a.localeCompare(b));
}

export function readGlbChunks(buffer) {
  if (buffer.byteLength < 20 || buffer.readUInt32LE(0) !== GLB_MAGIC) {
    throw new Error('GLB invalido.');
  }
  const jsonLen = buffer.readUInt32LE(12);
  if (buffer.readUInt32LE(16) !== CHUNK_JSON) throw new Error('Chunk JSON ausente no GLB.');
  const gltf = JSON.parse(buffer.subarray(20, 20 + jsonLen).toString('utf8'));
  const binHeaderOff = 20 + jsonLen;
  if (binHeaderOff + 8 > buffer.byteLength || buffer.readUInt32LE(binHeaderOff + 4) !== CHUNK_BIN) {
    return { gltf, bin: Buffer.alloc(0) };
  }
  const binLen = buffer.readUInt32LE(binHeaderOff);
  return {
    gltf,
    bin: buffer.subarray(binHeaderOff + 8, binHeaderOff + 8 + binLen),
  };
}

export function writeGlbChunks(gltf, bin) {
  const jsonBuf = align4(Buffer.from(JSON.stringify(gltf), 'utf8'), 0x20);
  const binBuf = align4(bin, 0x00);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(GLB_MAGIC, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + binBuf.length, 8);
  const jsonHead = Buffer.alloc(8);
  jsonHead.writeUInt32LE(jsonBuf.length, 0);
  jsonHead.writeUInt32LE(CHUNK_JSON, 4);
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(binBuf.length, 0);
  binHead.writeUInt32LE(CHUNK_BIN, 4);
  return Buffer.concat([header, jsonHead, jsonBuf, binHead, binBuf]);
}

function classifyGlbImageRoles(gltf) {
  const roles = new Map();
  const textures = gltf.textures ?? [];
  const mark = (texIdx, isLinear) => {
    if (typeof texIdx !== 'number') return;
    const tex = textures[texIdx];
    const src = tex?.source ?? tex?.extensions?.['EXT_texture_webp']?.source;
    if (typeof src !== 'number' || roles.get(src) === 'srgb') return;
    roles.set(src, isLinear ? 'linear' : 'srgb');
  };
  for (const mat of gltf.materials ?? []) {
    mark(mat.normalTexture?.index, true);
    mark(mat.occlusionTexture?.index, true);
    mark(mat.pbrMetallicRoughness?.metallicRoughnessTexture?.index, true);
    mark(mat.pbrMetallicRoughness?.baseColorTexture?.index, false);
    mark(mat.emissiveTexture?.index, false);
  }
  return roles;
}

function patchGlbTextureExtensions(gltf, convertedImages) {
  for (const tex of gltf.textures ?? []) {
    const src = tex.source ?? tex.extensions?.['EXT_texture_webp']?.source;
    if (typeof src !== 'number' || !convertedImages.has(src)) continue;
    const nextExt = { ...(tex.extensions ?? {}) };
    delete nextExt['EXT_texture_webp'];
    nextExt['KHR_texture_basisu'] = { source: src };
    tex.extensions = nextExt;
    delete tex.source;
  }
  const hasWebp = (gltf.images ?? []).some((im) => im.mimeType === 'image/webp');
  const updateList = (list) => {
    const set = new Set(list ?? []);
    set.add('KHR_texture_basisu');
    if (!hasWebp) set.delete('EXT_texture_webp');
    return [...set];
  };
  gltf.extensionsUsed = updateList(gltf.extensionsUsed);
  gltf.extensionsRequired = updateList(gltf.extensionsRequired);
}

function rebuildGlbBin(gltf, oldBin, replacements) {
  const parts = [];
  let offset = 0;
  for (const [i, bv] of (gltf.bufferViews ?? []).entries()) {
    const start = bv.byteOffset ?? 0;
    const raw = replacements.get(i) ?? oldBin.subarray(start, start + bv.byteLength);
    const padded = align4(raw, 0x00);
    bv.byteOffset = offset;
    bv.byteLength = raw.length;
    parts.push(padded);
    offset += padded.length;
  }
  const nextBin = Buffer.concat(parts);
  if (gltf.buffers?.[0]) gltf.buffers[0].byteLength = nextBin.length;
  return nextBin;
}

export function collectGlbImageJobs(glbFiles, gameAssetsDir, backupDir, cache) {
  const jobs = new Map();
  const parsed = glbFiles.map((filePath) => {
    const relPath = path.relative(gameAssetsDir, filePath).replaceAll('\\', '/');
    const backupPath = path.join(backupDir, relPath);
    const sourcePath = fs.existsSync(backupPath) ? backupPath : filePath;
    const { gltf, bin } = readGlbChunks(fs.readFileSync(sourcePath));
    const roles = classifyGlbImageRoles(gltf);
    const refs = (gltf.images ?? []).map((im, idx) => {
      if (im.mimeType !== 'image/webp' || typeof im.bufferView !== 'number') return null;
      const bv = gltf.bufferViews[im.bufferView];
      const start = bv.byteOffset ?? 0;
      const raw = bin.subarray(start, start + bv.byteLength);
      const oetf = roles.get(idx) ?? 'srgb';
      const key = `${crypto.createHash('sha256').update(raw).digest('hex')}:${oetf}`;
      if (!cache.has(key) && !jobs.has(key)) jobs.set(key, { key, raw, oetf });
      return { idx, bvIdx: im.bufferView, key };
    });
    return { filePath, relPath, gltf, bin, refs };
  });
  return { parsed, jobs: [...jobs.values()] };
}

export function applyConvertedGlb(entry, cache) {
  const replacements = new Map();
  const converted = new Set();
  for (const ref of entry.refs) {
    if (!ref) continue;
    replacements.set(ref.bvIdx, cache.get(ref.key));
    entry.gltf.images[ref.idx].mimeType = 'image/ktx2';
    converted.add(ref.idx);
  }
  if (converted.size === 0) return;
  patchGlbTextureExtensions(entry.gltf, converted);
  const nextBin = rebuildGlbBin(entry.gltf, entry.bin, replacements);
  fs.writeFileSync(entry.filePath, writeGlbChunks(entry.gltf, nextBin));
}
