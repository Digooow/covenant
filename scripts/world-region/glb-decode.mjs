import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

/**
 * Lê um `.glb` do jogo (malha Draco, textura KTX2) no Node, sem navegador: posições, UVs, índices
 * e a imagem em RGBA. Serve só às ferramentas de preparo do mundo.
 */
const GLB = { JSON_LENGTH_AT: 12, JSON_AT: 20, CHUNK_HEADER: 8 };
const BABYLON = path.resolve('node_modules/@babylonjs');

/** Os decodificadores são scripts de navegador (uma `var` com a fábrica): aqui viram uma função. */
function loadBrowserScript(file, factoryName) {
  const full = path.join(BABYLON, file);
  const source = `${fs.readFileSync(full, 'utf8')}\nreturn ${factoryName};`;
  const run = vm.compileFunction(source, ['require', '__filename', '__dirname'], {
    filename: full,
  });
  return run(createRequire(import.meta.url), full, path.dirname(full));
}

/** Os módulos wasm dos decodificadores pedem os arquivos por `fetch`; aqui eles vêm do disco. */
function serveWasmFromDisk() {
  const network = globalThis.fetch;
  globalThis.fetch = (url, init) => {
    const target = String(url);
    if (!target.startsWith('file:')) return network(url, init);
    const headers = { 'content-type': 'application/wasm' };
    return Promise.resolve(new Response(fs.readFileSync(new URL(target)), { headers }));
  };
}

let toolsPromise;

async function loadTools() {
  serveWasmFromDisk();
  const draco = await loadBrowserScript(
    'core/assets/Draco/draco_decoder_gltf.js',
    'DracoDecoderModule',
  )();
  const ktx2 = await import(pathToFileURL(path.join(BABYLON, 'ktx2decoder/index.js')).href);
  const wasm = (file) => pathToFileURL(path.join(BABYLON, 'ktx2decoder/wasm', file)).href;
  ktx2.MSCTranscoder.WasmModuleURL = wasm('msc_basis_transcoder.wasm');
  ktx2.LiteTranscoder_UASTC_RGBA_UNORM.WasmModuleURL = wasm('uastc_rgba8_unorm_v2.wasm');
  ktx2.LiteTranscoder_UASTC_RGBA_SRGB.WasmModuleURL = wasm('uastc_rgba8_srgb_v2.wasm');
  ktx2.ZSTDDecoder.WasmModuleURL = wasm('zstddec.wasm');
  ktx2.MSCTranscoder.JSModule = loadBrowserScript(
    'ktx2decoder/wasm/msc_basis_transcoder.js',
    'MSC_TRANSCODER',
  );
  return { draco, decoder: new ktx2.KTX2Decoder() };
}

function readChunks(file) {
  const bytes = fs.readFileSync(file);
  const jsonLength = bytes.readUInt32LE(GLB.JSON_LENGTH_AT);
  const json = JSON.parse(bytes.subarray(GLB.JSON_AT, GLB.JSON_AT + jsonLength).toString('utf8'));
  const bin = bytes.subarray(GLB.JSON_AT + jsonLength + GLB.CHUNK_HEADER);
  return {
    json,
    view: (index) => {
      const { byteOffset = 0, byteLength } = json.bufferViews[index];
      return new Uint8Array(bin.subarray(byteOffset, byteOffset + byteLength));
    },
  };
}

function readDracoAttribute(draco, decoder, mesh, uniqueId, stride) {
  const attribute = decoder.GetAttributeByUniqueId(mesh, uniqueId);
  const values = new draco.DracoFloat32Array();
  decoder.GetAttributeFloatForAllPoints(mesh, attribute, values);
  const out = Float32Array.from({ length: mesh.num_points() * stride }, (_, i) =>
    values.GetValue(i),
  );
  draco.destroy(values);
  return out;
}

function decodeDraco(draco, data, attributes) {
  const decoder = new draco.Decoder();
  const buffer = new draco.DecoderBuffer();
  buffer.Init(new Int8Array(data.buffer, data.byteOffset, data.byteLength), data.byteLength);
  const mesh = new draco.Mesh();
  const status = decoder.DecodeBufferToMesh(buffer, mesh);
  if (!status.ok()) throw new Error(`Malha Draco inválida: ${status.error_msg()}`);
  const face = new draco.DracoInt32Array();
  const indices = new Uint32Array(mesh.num_faces() * 3);
  for (let f = 0; f < mesh.num_faces(); f += 1) {
    decoder.GetFaceFromMesh(mesh, f, face);
    for (let corner = 0; corner < 3; corner += 1) indices[f * 3 + corner] = face.GetValue(corner);
  }
  const result = {
    indices,
    positions: readDracoAttribute(draco, decoder, mesh, attributes.POSITION, 3),
    uvs: readDracoAttribute(draco, decoder, mesh, attributes.TEXCOORD_0, 2),
  };
  for (const item of [face, mesh, buffer, decoder]) draco.destroy(item);
  return result;
}

const NO_GPU_FORMATS = {
  astc: false,
  bptc: false,
  s3tc: false,
  pvrtc: false,
  etc2: false,
  etc1: false,
};

/** Um tamanho pequeno basta para a cor média; `maxSide` escolhe o mip. */
async function decodeImage(decoder, bytes, maxSide) {
  const decoded = await decoder.decode(bytes, NO_GPU_FORMATS, {
    forceRGBA: true,
  });
  const mip = decoded.mipmaps.find((level) => level.width <= maxSide) ?? decoded.mipmaps.at(-1);
  return { width: mip.width, height: mip.height, rgba: mip.data };
}

/** `part` escolhe a peça do modelo: as árvores secas têm casca e folhas separadas. */
export async function decodeGlb(file, { maxTextureSide = 256, part = 0 } = {}) {
  toolsPromise ??= loadTools();
  const { draco, decoder } = await toolsPromise;
  const { json, view } = readChunks(file);
  const primitive = json.meshes[0].primitives[part];
  const compressed = primitive.extensions.KHR_draco_mesh_compression;
  const mesh = decodeDraco(draco, view(compressed.bufferView), compressed.attributes);
  const texture = json.materials[primitive.material].pbrMetallicRoughness.baseColorTexture;
  const { source } = json.textures[texture.index].extensions.KHR_texture_basisu;
  const image = await decodeImage(decoder, view(json.images[source].bufferView), maxTextureSide);
  return { ...mesh, image };
}
