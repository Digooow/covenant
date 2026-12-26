import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DRACO_SRC_DIR = path.join(REPO_ROOT, 'node_modules', '@babylonjs', 'core', 'assets', 'Draco');
const DRACO_DEST_DIR = path.join(REPO_ROOT, 'apps', 'web', 'public', 'assets', 'draco');
const DRACO_FILES = [
  'draco_decoder_gltf.wasm',
  'draco_wasm_wrapper_gltf.js',
  'draco_decoder_gltf.js',
  'draco_decoder.wasm',
  'draco_wasm_wrapper.js',
  'draco_decoder.js',
];

const HAVOK_SRC_FILE = path.join(
  REPO_ROOT,
  'node_modules',
  '@babylonjs',
  'havok',
  'lib',
  'esm',
  'HavokPhysics.wasm',
);
const HAVOK_DEST_DIR = path.join(REPO_ROOT, 'apps', 'web', 'public', 'assets', 'havok');

/**
 * Conversores GLSL → WGSL do motor WebGPU (world-engine-backend.ts). Vêm do pacote do Babylon,
 * na mesma versão do motor, porque a política de segurança do site não carrega script de CDN.
 */
const WEBGPU_SRC_DIR = path.join(REPO_ROOT, 'node_modules', '@babylonjs', 'core', 'assets');
const WEBGPU_DEST_DIR = path.join(REPO_ROOT, 'apps', 'web', 'public', 'assets', 'babylon-webgpu');
const WEBGPU_FILES = [
  ['glslang', 'glslang.js'],
  ['glslang', 'glslang.wasm'],
  ['twgsl', 'twgsl.js'],
  ['twgsl', 'twgsl.wasm'],
];

/**
 * Decodificador e transcoders `.ktx2` / Basis Universal auto-hospedados (ADR-0001 / MEL-28).
 * Evita dependência de `cdn.babylonjs.com` e respeita CSP/COOP/COEP estritos.
 */
const KTX2_PKG_DIR = path.join(REPO_ROOT, 'node_modules', '@babylonjs', 'ktx2decoder');
const KTX2_WASM_SRC_DIR = path.join(KTX2_PKG_DIR, 'wasm');
const KTX2_LEGACY_ENTRY = path.join(KTX2_PKG_DIR, 'legacy', 'legacy.js');
const KTX2_DEST_DIR = path.join(REPO_ROOT, 'apps', 'web', 'public', 'assets', 'ktx2');
const KTX2_BUNDLE_DEST = path.join(KTX2_DEST_DIR, 'babylon.ktx2Decoder.js');
const KTX2_WASM_FILES = [
  'msc_basis_transcoder.js',
  'msc_basis_transcoder.wasm',
  'uastc_astc.wasm',
  'uastc_bc7.wasm',
  'uastc_r8_unorm.wasm',
  'uastc_rg8_unorm.wasm',
  'uastc_rgba8_srgb_v2.wasm',
  'uastc_rgba8_unorm_v2.wasm',
  'zstddec.wasm',
];

function copyIfChanged(srcPath, destPath) {
  const srcSize = fs.statSync(srcPath).size;
  const needsCopy = !fs.existsSync(destPath) || fs.statSync(destPath).size !== srcSize;
  if (needsCopy) {
    fs.copyFileSync(srcPath, destPath);
  }
}

async function buildKtx2DecoderBundle() {
  const entryStat = fs.statSync(KTX2_LEGACY_ENTRY);
  if (
    fs.existsSync(KTX2_BUNDLE_DEST) &&
    fs.statSync(KTX2_BUNDLE_DEST).mtimeMs >= entryStat.mtimeMs
  ) {
    return;
  }
  const { build } = await import('esbuild');
  await build({
    entryPoints: [KTX2_LEGACY_ENTRY],
    outfile: KTX2_BUNDLE_DEST,
    bundle: true,
    format: 'iife',
    globalName: 'KTX2DECODER',
    platform: 'browser',
    target: ['es2022'],
    minify: true,
    legalComments: 'none',
    // Os workers do Babylon importam via classic script; `KTX2DECODER` fica exposto em globalThis.
    footer: { js: 'globalThis.KTX2DECODER=KTX2DECODER;' },
  });
}

if (!fs.existsSync(DRACO_SRC_DIR)) {
  throw new Error(`Missing Babylon.js Draco decoder directory: ${DRACO_SRC_DIR}`);
}
if (!fs.existsSync(HAVOK_SRC_FILE)) {
  throw new Error(`Missing Babylon.js Havok WASM file: ${HAVOK_SRC_FILE}`);
}
if (!fs.existsSync(KTX2_WASM_SRC_DIR) || !fs.existsSync(KTX2_LEGACY_ENTRY)) {
  throw new Error(`Missing Babylon.js KTX2 decoder package: ${KTX2_PKG_DIR}`);
}

fs.mkdirSync(DRACO_DEST_DIR, { recursive: true });
for (const fileName of DRACO_FILES) {
  copyIfChanged(path.join(DRACO_SRC_DIR, fileName), path.join(DRACO_DEST_DIR, fileName));
}

fs.mkdirSync(HAVOK_DEST_DIR, { recursive: true });
copyIfChanged(HAVOK_SRC_FILE, path.join(HAVOK_DEST_DIR, 'HavokPhysics.wasm'));

for (const [folder, fileName] of WEBGPU_FILES) {
  const srcPath = path.join(WEBGPU_SRC_DIR, folder, fileName);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Missing Babylon.js WebGPU shader converter: ${srcPath}`);
  }
  const destDir = path.join(WEBGPU_DEST_DIR, folder);
  fs.mkdirSync(destDir, { recursive: true });
  copyIfChanged(srcPath, path.join(destDir, fileName));
}

fs.mkdirSync(KTX2_DEST_DIR, { recursive: true });
for (const fileName of KTX2_WASM_FILES) {
  const srcPath = path.join(KTX2_WASM_SRC_DIR, fileName);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Missing Babylon.js KTX2 transcoder asset: ${srcPath}`);
  }
  copyIfChanged(srcPath, path.join(KTX2_DEST_DIR, fileName));
}
await buildKtx2DecoderBundle();
