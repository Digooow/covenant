#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { findExecutable } from './resolve-executable.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const PALETTE_JSON_PATH = path.join(REPO_ROOT, 'scripts', 'blender', 'atlas-palette.json');
const ADDON_SOURCE_PATH = path.join(REPO_ROOT, 'scripts', 'blender', 'atlas_studio_addon.py');
const GAME_ASSETS_DIR = path.join(REPO_ROOT, 'apps', 'web', 'public', 'assets', 'game');
const MANIFEST_PATH = path.join(GAME_ASSETS_DIR, 'asset-manifest.json');
const MASTER_BLEND_PATH = path.join(REPO_ROOT, 'art-source', 'scenes', 'atlas-studio-master.blend');

const ALLOWED_ASSET_PREFIXES = new Set([
  'chr',
  'crt',
  'itm',
  'ico',
  'env',
  'ui',
  'vfx',
  'tex',
  'fnt',
  'mus',
]);
const FORBIDDEN_LICENSES = new Set(['gpl', 'gpl-3.0', 'agpl', 'agpl-3.0', 'cc-by-sa']);
const ASSET_FILENAME_RE = /^[a-z0-9]+_[a-z0-9]+_[a-z0-9-]+(?:_[a-z0-9-]+)*\.[a-z0-9]+$/;

function srgbChannelToLinear(value) {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function rgbToOklab(rByte, gByte, bByte) {
  const r = srgbChannelToLinear(rByte);
  const g = srgbChannelToLinear(gByte);
  const b = srgbChannelToLinear(bByte);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function loadAtlasPalette(palettePath = PALETTE_JSON_PATH) {
  const raw = JSON.parse(fs.readFileSync(palettePath, 'utf8'));
  const hexes = [
    ...Object.values(raw.familias).flatMap((f) => f.passos),
    ...Object.values(raw.peles).flatMap((p) => p.passos),
    ...Object.values(raw.especiais).map((e) => e.hex),
  ];
  const entries = hexes.map((hex) => {
    const clean = hex.toLowerCase();
    const rgb = [1, 3, 5].map((idx) => Number.parseInt(clean.slice(idx, idx + 2), 16));
    return { hex: clean, rgb, lab: rgbToOklab(rgb[0], rgb[1], rgb[2]) };
  });
  return { hexSet: new Set(entries.map((e) => e.hex)), entries };
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

function unfilterPngScanline(filter, rowIdx, stride, channels, raw, out) {
  const inBase = rowIdx * (stride + 1) + 1;
  const outBase = rowIdx * stride;
  for (let x = 0; x < stride; x += 1) {
    const left = x >= channels ? out[outBase + x - channels] : 0;
    const up = rowIdx > 0 ? out[outBase - stride + x] : 0;
    const upLeft = x >= channels && rowIdx > 0 ? out[outBase - stride + x - channels] : 0;
    let val = raw[inBase + x];
    if (filter === 1) val += left;
    else if (filter === 2) val += up;
    else if (filter === 3) val += Math.floor((left + up) / 2);
    else if (filter === 4) val += paethPredictor(left, up, upLeft);
    out[outBase + x] = val & 255;
  }
}

function parsePngHeaderChunk(chunk) {
  return {
    width: chunk.readUInt32BE(0),
    height: chunk.readUInt32BE(4),
    bitDepth: chunk[8],
    colorType: chunk[9],
    interlace: chunk[12],
  };
}

function parsePngChunks(buffer) {
  let pos = 8;
  let header = null;
  let plte = null;
  let trns = null;
  const idat = [];
  while (pos < buffer.length) {
    const length = buffer.readUInt32BE(pos);
    const type = buffer.toString('ascii', pos + 4, pos + 8);
    const chunk = buffer.subarray(pos + 8, pos + 8 + length);
    pos += 12 + length;
    if (type === 'IHDR') header = parsePngHeaderChunk(chunk);
    else if (type === 'PLTE') plte = chunk;
    else if (type === 'tRNS') trns = chunk;
    else if (type === 'IDAT') idat.push(chunk);
    else if (type === 'IEND') break;
  }
  return { header, plte, trns, idat };
}

function validatePngHeader(header) {
  if (header?.bitDepth !== 8 || header.interlace !== 0 || ![2, 3, 6].includes(header.colorType)) {
    throw new Error('PNG nao suportado: utilize 8 bits, sem entrelacamento, RGB/RGBA/indexado.');
  }
}

function unpackPngRgbaPixels(header, decoded, channels, plte, trns) {
  const pixelCount = header.width * header.height;
  const rgba = Buffer.alloc(pixelCount * 4);
  for (let i = 0; i < pixelCount; i += 1) {
    const dst = i * 4;
    if (header.colorType === 3) {
      const idx = decoded[i];
      rgba[dst] = plte[idx * 3];
      rgba[dst + 1] = plte[idx * 3 + 1];
      rgba[dst + 2] = plte[idx * 3 + 2];
      rgba[dst + 3] = trns && idx < trns.length ? trns[idx] : 255;
      continue;
    }
    const src = i * channels;
    rgba[dst] = decoded[src];
    rgba[dst + 1] = decoded[src + 1];
    rgba[dst + 2] = decoded[src + 2];
    rgba[dst + 3] = header.colorType === 6 ? decoded[src + 3] : 255;
  }
  return rgba;
}

export function decodePngRgba(buffer) {
  const { header, plte, trns, idat } = parsePngChunks(buffer);
  validatePngHeader(header);

  const channels = { 2: 3, 3: 1, 6: 4 }[header.colorType];
  const raw = inflateSync(Buffer.concat(idat));
  const stride = header.width * channels;
  const decoded = Buffer.alloc(stride * header.height);
  for (let y = 0; y < header.height; y += 1) {
    unfilterPngScanline(raw[y * (stride + 1)], y, stride, channels, raw, decoded);
  }

  return {
    width: header.width,
    height: header.height,
    rgba: unpackPngRgbaPixels(header, decoded, channels, plte, trns),
  };
}

export function encodePngRgba(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const makeChunk = (type, payload) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(payload.length, 0);
    head.write(type, 4, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), payload])) >>> 0, 0);
    return Buffer.concat([head, payload, crcBuf]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', deflateSync(raw)),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function findNearestAtlasRgb(r, g, b, entries) {
  const lab = rgbToOklab(r, g, b);
  let best = entries[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const entry of entries) {
    const dl = lab[0] - entry.lab[0];
    const da = lab[1] - entry.lab[1];
    const db = lab[2] - entry.lab[2];
    const dist = dl * dl + da * da + db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = entry;
    }
  }
  return best.rgb;
}

function resolveQuantizedAlpha(rawAlpha, allowAlpha) {
  if (allowAlpha) {
    return rawAlpha;
  }
  return rawAlpha >= 128 ? 255 : 0;
}

export function quantizePngBuffer(buffer, options = {}) {
  const allowAlpha = Boolean(options.allowAlpha);
  const palette = options.palette ?? loadAtlasPalette();
  const { width, height, rgba } = decodePngRgba(buffer);
  const out = Buffer.from(rgba);
  const cache = new Map();

  for (let i = 0; i < width * height; i += 1) {
    const off = i * 4;
    const alpha = resolveQuantizedAlpha(out[off + 3], allowAlpha);
    if (alpha === 0) {
      out[off] = 0;
      out[off + 1] = 0;
      out[off + 2] = 0;
      out[off + 3] = 0;
      continue;
    }
    const key = (out[off] << 16) | (out[off + 1] << 8) | out[off + 2];
    let mapped = cache.get(key);
    if (!mapped) {
      mapped = findNearestAtlasRgb(out[off], out[off + 1], out[off + 2], palette.entries);
      cache.set(key, mapped);
    }
    out[off] = mapped[0];
    out[off + 1] = mapped[1];
    out[off + 2] = mapped[2];
    out[off + 3] = alpha;
  }
  return encodePngRgba(width, height, out);
}

export function verifyPngPaletteBuffer(buffer, options = {}) {
  const allowAlpha = Boolean(options.allowAlpha);
  const palette = options.palette ?? loadAtlasPalette();
  const { width, height, rgba } = decodePngRgba(buffer);
  let opaqueCount = 0;
  let partialAlphaCount = 0;
  const offPalette = new Map();

  for (let i = 0; i < width * height; i += 1) {
    const off = i * 4;
    const alpha = rgba[off + 3];
    if (alpha === 0) continue;
    if (alpha < 255) partialAlphaCount += 1;
    opaqueCount += 1;
    const hex = `#${[rgba[off], rgba[off + 1], rgba[off + 2]]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')}`;
    if (!palette.hexSet.has(hex)) {
      offPalette.set(hex, (offPalette.get(hex) ?? 0) + 1);
    }
  }

  const offPaletteCount = [...offPalette.values()].reduce((acc, n) => acc + n, 0);
  const ok = offPaletteCount === 0 && (allowAlpha || partialAlphaCount === 0);
  return { ok, opaqueCount, partialAlphaCount, offPaletteCount, offPalette };
}

function collectPngPaths(targetPath) {
  if (!fs.existsSync(targetPath)) {
    throw new Error(`Caminho nao encontrado: ${targetPath}`);
  }
  if (fs.statSync(targetPath).isDirectory()) {
    return fs
      .readdirSync(targetPath)
      .flatMap((name) => collectPngPaths(path.join(targetPath, name)));
  }
  return path.extname(targetPath).toLowerCase() === '.png' ? [targetPath] : [];
}

function resolvePrimitiveVertexCount(prim, accessors) {
  if (typeof prim.indices === 'number') {
    return accessors[prim.indices]?.count ?? 0;
  }
  const posIdx = prim.attributes?.POSITION;
  return typeof posIdx === 'number' ? (accessors[posIdx]?.count ?? 0) : 0;
}

function parseGlbSummary(buffer) {
  if (buffer.byteLength < 20 || buffer.readUInt32LE(0) !== 0x46546c67) {
    throw new Error('Arquivo .glb invalido.');
  }
  const chunkLength = buffer.readUInt32LE(12);
  const json = JSON.parse(buffer.subarray(20, 20 + chunkLength).toString('utf8'));
  const accessors = json.accessors ?? [];
  let triangles = 0;
  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      const count = resolvePrimitiveVertexCount(prim, accessors);
      triangles += Math.floor(count / 3);
    }
  }
  const maxBones = (json.skins ?? []).reduce(
    (max, skin) => Math.max(max, skin.joints?.length ?? 0),
    0,
  );
  return {
    triangles,
    maxBones,
    materials: (json.materials ?? []).length,
    sizeKb: Number((buffer.byteLength / 1024).toFixed(2)),
  };
}

/** Teto padrão de ossos (kit); um item pode subir até o teto máximo com "maxBones" (rig do Tripo). */
const DEFAULT_MAX_BONES = 64;
const MAX_BONES_CEILING = 128;

function boneLimitFor(entry) {
  const requested = Number(entry.maxBones ?? DEFAULT_MAX_BONES);
  if (!Number.isInteger(requested) || requested < 1) return DEFAULT_MAX_BONES;
  return Math.min(requested, MAX_BONES_CEILING);
}

function validateManifestAssetFile(id, relFile, baseDir, errors, maxBones = DEFAULT_MAX_BONES) {
  const normalized = String(relFile).replaceAll('\\', '/');
  const fileName = path.posix.basename(normalized);
  const prefix = fileName.split('_')[0];
  if (!ASSET_FILENAME_RE.test(fileName) || !ALLOWED_ASSET_PREFIXES.has(prefix)) {
    errors.push(`[${id}] Nome fora da convencao (${fileName}).`);
  }
  const fullPath = path.join(baseDir, normalized);
  if (!fs.existsSync(fullPath)) {
    errors.push(`[${id}] Arquivo ausente no disco: ${normalized}`);
    return;
  }
  if (normalized.endsWith('.glb')) {
    const glb = parseGlbSummary(fs.readFileSync(fullPath));
    if (glb.maxBones > maxBones) {
      errors.push(`[${id}] GLB excede ${maxBones} ossos (${glb.maxBones}).`);
    }
  }
}

export function validateGameAssetsManifest(
  manifestPath = MANIFEST_PATH,
  baseDir = GAME_ASSETS_DIR,
) {
  if (!fs.existsSync(manifestPath)) {
    return ['Manifesto ausente em apps/web/public/assets/game/asset-manifest.json'];
  }
  const data = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!Array.isArray(data.assets)) {
    return ['Campo "assets" precisa ser um array no asset-manifest.json.'];
  }
  const errors = [];
  for (const entry of data.assets) {
    const id = String(entry.id ?? '(sem-id)');
    const license = String(entry.license ?? '').toLowerCase();
    if (!license || FORBIDDEN_LICENSES.has(license)) {
      errors.push(`[${id}] Licenca ausente ou proibida (${entry.license ?? 'vazia'}).`);
    }
    const files = Array.isArray(entry.files) ? entry.files : [];
    if (files.length === 0) {
      errors.push(`[${id}] Nenhum arquivo listado em "files".`);
    }
    for (const relFile of files) {
      validateManifestAssetFile(id, relFile, baseDir, errors, boneLimitFor(entry));
    }
  }
  return errors;
}

function resolveBlenderExecutable() {
  const blenderBin = findExecutable('blender');
  if (blenderBin) {
    return blenderBin;
  }
  throw new Error('Executavel do Blender nao encontrado no PATH nem em Program Files.');
}

function runBlenderSetup() {
  const blenderExe = resolveBlenderExecutable();
  const addonsDir = execFileSync(
    blenderExe,
    [
      '--background',
      '--factory-startup',
      '--python-expr',
      "import bpy; print('ADDON_DIR=' + bpy.utils.user_resource('SCRIPTS', path='addons', create=True))",
    ],
    { encoding: 'utf8' },
  )
    .split(/\r?\n/)
    .find((line) => line.startsWith('ADDON_DIR='))
    ?.slice('ADDON_DIR='.length)
    .trim();

  if (!addonsDir) {
    throw new Error('Nao foi possivel localizar a pasta de add-ons do Blender.');
  }

  fs.mkdirSync(addonsDir, { recursive: true });
  const targetAddon = path.join(addonsDir, 'atlas_studio_addon.py');
  fs.copyFileSync(ADDON_SOURCE_PATH, targetAddon);

  fs.mkdirSync(path.dirname(MASTER_BLEND_PATH), { recursive: true });
  const setupPy = [
    'import bpy',
    'import addon_utils',
    "addon_utils.enable('atlas_studio_addon', default_set=True, persistent=True)",
    'bpy.ops.wm.save_userpref()',
    'import atlas_studio_addon',
    `atlas_studio_addon.setup_atlas_scene(size_class='M', smooth_mode=False, repo_root=${JSON.stringify(REPO_ROOT)}, enable_lineart=True)`,
    `bpy.context.scene.atlas_studio.repo_root = ${JSON.stringify(REPO_ROOT)}`,
    `bpy.ops.wm.save_as_mainfile(filepath=${JSON.stringify(MASTER_BLEND_PATH)})`,
    "print('ATLAS_MASTER_SAVED')",
  ].join('\n');

  const out = execFileSync(blenderExe, ['--background', '--python-expr', setupPy], {
    encoding: 'utf8',
  });
  if (!out.includes('ATLAS_MASTER_SAVED')) {
    throw new Error(`Falha ao gerar cena mestre no Blender:\n${out}`);
  }
  console.log(`Add-on instalado em: ${targetAddon}`);
  console.log(`Cena mestre salva em: ${MASTER_BLEND_PATH}`);
}

function runQuantizeCli(args) {
  const allowAlpha = args.includes('--allow-alpha');
  const positional = args.filter((a) => !a.startsWith('--'));
  const [inputTarget, outputTarget] = positional;
  if (!inputTarget || !outputTarget) {
    throw new Error('Uso: quantize <entrada.png|pasta> <saida.png|pasta> [--allow-alpha]');
  }
  const palette = loadAtlasPalette();
  const absIn = path.resolve(inputTarget);
  const absOut = path.resolve(outputTarget);
  if (fs.statSync(absIn).isDirectory()) {
    fs.mkdirSync(absOut, { recursive: true });
    for (const file of collectPngPaths(absIn)) {
      const rel = path.relative(absIn, file);
      const dest = path.join(absOut, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, quantizePngBuffer(fs.readFileSync(file), { allowAlpha, palette }));
      console.log(`Quantizado: ${dest}`);
    }
    return;
  }
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  fs.writeFileSync(absOut, quantizePngBuffer(fs.readFileSync(absIn), { allowAlpha, palette }));
  console.log(`Quantizado: ${absOut}`);
}

function runVerifyPaletteCli(args) {
  const allowAlpha = args.includes('--allow-alpha');
  const targets = args.filter((a) => !a.startsWith('--'));
  if (targets.length === 0) {
    throw new Error('Uso: verify-palette <arquivo.png|pasta> [--allow-alpha]');
  }
  const palette = loadAtlasPalette();
  const files = targets.flatMap((t) => collectPngPaths(path.resolve(t)));
  if (files.length === 0) {
    throw new Error('Nenhum arquivo .png encontrado no alvo.');
  }
  let failed = 0;
  for (const file of files) {
    const res = verifyPngPaletteBuffer(fs.readFileSync(file), { allowAlpha, palette });
    if (!res.ok) failed += 1;
    console.log(
      `${res.ok ? 'OK   ' : 'FALHA'} ${file} | opacos=${res.opaqueCount} fora=${res.offPaletteCount} alfa_parcial=${res.partialAlphaCount}`,
    );
  }
  if (failed > 0) {
    process.exitCode = 1;
  }
}

function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'setup-blender') {
    runBlenderSetup();
    return;
  }
  if (command === 'quantize') {
    runQuantizeCli(rest);
    return;
  }
  if (command === 'verify-palette') {
    runVerifyPaletteCli(rest);
    return;
  }
  if (command === 'verify-manifest') {
    const errors = validateGameAssetsManifest();
    if (errors.length > 0) {
      for (const err of errors) console.error(err);
      process.exitCode = 1;
      return;
    }
    console.log('Asset manifest OK (0 erros).');
    return;
  }
  console.error('Comandos: setup-blender | quantize | verify-palette | verify-manifest');
  process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
