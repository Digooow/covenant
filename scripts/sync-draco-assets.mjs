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

function copyIfChanged(srcPath, destPath) {
  const srcSize = fs.statSync(srcPath).size;
  const needsCopy = !fs.existsSync(destPath) || fs.statSync(destPath).size !== srcSize;
  if (needsCopy) {
    fs.copyFileSync(srcPath, destPath);
  }
}

if (!fs.existsSync(DRACO_SRC_DIR)) {
  throw new Error(`Missing Babylon.js Draco decoder directory: ${DRACO_SRC_DIR}`);
}
if (!fs.existsSync(HAVOK_SRC_FILE)) {
  throw new Error(`Missing Babylon.js Havok WASM file: ${HAVOK_SRC_FILE}`);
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
