import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture2DArray } from '@babylonjs/core/Materials/Textures/rawTexture2DArray';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';

export const TERRAIN_TEXTURE_FORMAT = 'ktx2';
export const KTX2_UNCOMPRESSED_RGBA8 = 0x8058;
const KTX2_UNCOMPRESSED_R8 = 0x8229;
const KTX2_UNCOMPRESSED_RG8 = 0x822b;
const WEBGPU_BYTES_PER_ROW_ALIGN = 256;

const BLOCK_BYTES_8 = new Set([
  33776, // BC1_RGB
  33777, // BC1_RGBA
  35916, // SRGB BC1_RGB
  35917, // SRGB BC1_RGBA
  36196, // ETC1_RGB
  37492, // ETC2_RGB8
  37493, // ETC2_SRGB8
]);

export interface DecodedKtx2Mip {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array | null;
}

export interface DecodedKtx2Layer {
  readonly transcodedFormat: number;
  readonly mipmaps: readonly DecodedKtx2Mip[];
  readonly errors?: string | null;
}

export interface PackedTerrainMip {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export interface PackedTerrainKtx2 {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly format: number;
  readonly mipmaps: readonly PackedTerrainMip[];
}

export function isCompressedKtx2Format(format: number): boolean {
  return (
    format !== KTX2_UNCOMPRESSED_RGBA8 &&
    format !== KTX2_UNCOMPRESSED_R8 &&
    format !== KTX2_UNCOMPRESSED_RG8
  );
}

export function compressedBlockByteLength(format: number): number {
  return BLOCK_BYTES_8.has(format) ? 8 : 16;
}

export function selectBaseMipIndex(mipmaps: readonly DecodedKtx2Mip[], maxSize: number): number {
  const index = mipmaps.findIndex((mip) => mip.width <= maxSize && mip.height <= maxSize);
  return index >= 0 ? index : Math.max(0, mipmaps.length - 1);
}

export function packKtx2MipLevels(
  layers: readonly DecodedKtx2Layer[],
  maxSize: number,
): PackedTerrainKtx2 {
  const first = layers[0];
  if (!first || first.mipmaps.length === 0) {
    throw new Error('Camadas KTX2 de terreno vazias.');
  }
  const format = first.transcodedFormat;
  const startMip = selectBaseMipIndex(first.mipmaps, maxSize);
  const minMipCount = Math.min(...layers.map((layer) => layer.mipmaps.length));
  const packedMips: PackedTerrainMip[] = [];

  for (let mipIdx = startMip; mipIdx < minMipCount; mipIdx += 1) {
    const refMip = first.mipmaps[mipIdx];
    if (!refMip) throw new Error(`Mipmap KTX2 ausente no nivel ${mipIdx}.`);
    const layerData = layers.map((layer) => {
      if (layer.transcodedFormat !== format) {
        throw new Error('Formato KTX2 divergente entre camadas do terreno.');
      }
      const mip = layer.mipmaps[mipIdx];
      if (!mip?.data || mip.width !== refMip.width || mip.height !== refMip.height) {
        throw new Error(`Mipmap KTX2 inconsistente no nivel ${mipIdx}.`);
      }
      return mip.data;
    });
    const firstData = layerData[0];
    if (!firstData) throw new Error(`Camada KTX2 vazia no nivel ${mipIdx}.`);
    const layerBytes = firstData.byteLength;
    const merged = new Uint8Array(layerBytes * layers.length);
    layerData.forEach((data, layerIdx) => merged.set(data, layerIdx * layerBytes));
    packedMips.push({ width: refMip.width, height: refMip.height, data: merged });
  }

  const baseMip = packedMips[0];
  if (!baseMip) throw new Error('Nenhum mipmap KTX2 compativel encontrado.');
  return {
    width: baseMip.width,
    height: baseMip.height,
    depth: layers.length,
    format,
    mipmaps: packedMips,
  };
}

/** Alinha cada linha de blocos comprimidos para múltiplos de 256 bytes (WebGPU). */
export function padCompressedMipRows(
  packedMip: Uint8Array,
  blockRowsPerLayer: number,
  rawBytesPerRow: number,
  depth: number,
): { readonly data: Uint8Array; readonly bytesPerRow: number } {
  const bytesPerRow =
    Math.ceil(rawBytesPerRow / WEBGPU_BYTES_PER_ROW_ALIGN) * WEBGPU_BYTES_PER_ROW_ALIGN;
  if (bytesPerRow === rawBytesPerRow) return { data: packedMip, bytesPerRow };
  const totalRows = blockRowsPerLayer * depth;
  const padded = new Uint8Array(bytesPerRow * totalRows);
  for (let row = 0; row < totalRows; row += 1) {
    const srcStart = row * rawBytesPerRow;
    padded.set(packedMip.subarray(srcStart, srcStart + rawBytesPerRow), row * bytesPerRow);
  }
  return { data: padded, bytesPerRow };
}

function finalizeArrayTexture(texture: RawTexture2DArray, anisotropy: number): void {
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = anisotropy;
  const internal = texture.getInternalTexture();
  if (internal) {
    internal._extension = '.ktx2';
    internal.isReady = true;
  }
}

interface WebGpuEngineLike {
  readonly isWebGPU?: boolean;
  readonly _device?: {
    readonly queue: {
      writeTexture(
        dst: {
          readonly texture: unknown;
          readonly mipLevel: number;
          readonly origin: { readonly x: number; readonly y: number; readonly z: number };
        },
        data: Uint8Array,
        layout: {
          readonly offset: number;
          readonly bytesPerRow: number;
          readonly rowsPerImage: number;
        },
        size: {
          readonly width: number;
          readonly height: number;
          readonly depthOrArrayLayers: number;
        },
      ): void;
    };
  };
}

interface HardwareTextureLike {
  readonly underlyingResource?: unknown;
}

function uploadCompressedArrayWebGpu(
  scene: Scene,
  packed: PackedTerrainKtx2,
  anisotropy: number,
): RawTexture2DArray {
  const texture = new RawTexture2DArray(
    null,
    packed.width,
    packed.height,
    packed.depth,
    packed.format,
    scene,
    // `true` aloca toda a cadeia de mipmaps no WebGPU; desativado logo abaixo antes do upload.
    packed.mipmaps.length > 1,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
    0,
    0,
    packed.mipmaps.length,
  );
  const blockBytes = compressedBlockByteLength(packed.format);
  const engine = scene.getEngine() as unknown as WebGpuEngineLike;
  const internal = texture.getInternalTexture();
  if (internal) internal.generateMipMaps = false;
  const gpuTex = (internal?._hardwareTexture as HardwareTextureLike | null)?.underlyingResource;
  const queue = engine._device?.queue;

  for (const [level, mip] of packed.mipmaps.entries()) {
    const blocksX = Math.max(1, Math.ceil(mip.width / 4));
    const blocksY = Math.max(1, Math.ceil(mip.height / 4));
    const rawBytesPerRow = blocksX * blockBytes;
    if (rawBytesPerRow % WEBGPU_BYTES_PER_ROW_ALIGN === 0 || !queue || !gpuTex) {
      texture.updateMipLevel(mip.data, level);
      continue;
    }
    const aligned = padCompressedMipRows(mip.data, blocksY, rawBytesPerRow, packed.depth);
    queue.writeTexture(
      { texture: gpuTex, mipLevel: level, origin: { x: 0, y: 0, z: 0 } },
      aligned.data,
      { offset: 0, bytesPerRow: aligned.bytesPerRow, rowsPerImage: blocksY },
      { width: blocksX * 4, height: blocksY * 4, depthOrArrayLayers: packed.depth },
    );
  }
  finalizeArrayTexture(texture, anisotropy);
  return texture;
}

function uploadCompressedArrayWebGl2(
  scene: Scene,
  packed: PackedTerrainKtx2,
  anisotropy: number,
): RawTexture2DArray {
  const texture = new RawTexture2DArray(
    null,
    packed.width,
    packed.height,
    packed.depth,
    Constants.TEXTUREFORMAT_RGBA,
    scene,
    false,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  const gl = (scene.getEngine() as unknown as { readonly _gl?: WebGL2RenderingContext })._gl;
  const internal = texture.getInternalTexture();
  const hwTex = (internal?._hardwareTexture as HardwareTextureLike | null)?.underlyingResource;
  if (gl && hwTex instanceof WebGLTexture) {
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, hwTex);
    for (const [level, mip] of packed.mipmaps.entries()) {
      gl.compressedTexImage3D(
        gl.TEXTURE_2D_ARRAY,
        level,
        packed.format,
        mip.width,
        mip.height,
        packed.depth,
        0,
        mip.data,
      );
    }
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_BASE_LEVEL, 0);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAX_LEVEL, packed.mipmaps.length - 1);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
  }
  if (internal) {
    internal.format = packed.format;
    internal.generateMipMaps = false;
  }
  finalizeArrayTexture(texture, anisotropy);
  return texture;
}

export function createTerrainArrayTextureFromPacked(
  scene: Scene,
  packed: PackedTerrainKtx2,
  anisotropy: number,
): RawTexture2DArray {
  const baseMip = packed.mipmaps[0];
  if (!baseMip) throw new Error('Mipmap base KTX2 ausente.');
  if (!isCompressedKtx2Format(packed.format)) {
    const texture = new RawTexture2DArray(
      baseMip.data,
      packed.width,
      packed.height,
      packed.depth,
      Constants.TEXTUREFORMAT_RGBA,
      scene,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
    );
    finalizeArrayTexture(texture, anisotropy);
    return texture;
  }
  const engine = scene.getEngine() as unknown as WebGpuEngineLike;
  if (engine.isWebGPU) {
    return uploadCompressedArrayWebGpu(scene, packed, anisotropy);
  }
  return uploadCompressedArrayWebGl2(scene, packed, anisotropy);
}
