import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture2DArray } from '@babylonjs/core/Materials/Textures/rawTexture2DArray';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { TERRAIN_LAYERS, type TerrainLook } from './world-terrain-layers';

const TERRAIN_TEXTURE_FORMAT = 'webp';
const RGBA_CHANNELS = 4;
export const DEFAULT_TERRAIN_ANISOTROPY = 4;
const FALLBACK_GREY = 150;

export function terrainTextureUrl(
  look: TerrainLook,
  layer: (typeof TERRAIN_LAYERS)[number],
): string {
  return `${look.textureRoot}/tex_terreno_${look.textureFor[layer]}.${TERRAIN_TEXTURE_FORMAT}`;
}

async function fetchLayerBlob(url: string, signal: AbortSignal): Promise<Blob> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Textura de terreno indisponível: ${url}`);
  return response.blob();
}

async function decodeLayerInto(
  blob: Blob,
  size: number,
  context: OffscreenCanvasRenderingContext2D,
  packed: Uint8Array,
  offset: number,
): Promise<void> {
  const bitmap = await createImageBitmap(blob, {
    resizeWidth: size,
    resizeHeight: size,
    resizeQuality: 'high',
  });
  try {
    context.drawImage(bitmap, 0, 0);
    packed.set(context.getImageData(0, 0, size, size).data, offset);
  } finally {
    // Libera imediatamente o bitmap decodificado para não acumular todas as camadas na RAM/GPU.
    bitmap.close();
  }
}

async function decodeBlobsIntoPacked(blobs: readonly Blob[], size: number): Promise<Uint8Array> {
  const layerBytes = size * size * RGBA_CHANNELS;
  const packed = new Uint8Array(layerBytes * blobs.length);
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas 2D indisponível para montar as texturas do terreno.');
  // Decodifica uma camada por vez via cadeia de Promises (evita pico de N ImageBitmaps e no-await-in-loop).
  await blobs.reduce<Promise<void>>(
    (chain, blob, index) =>
      chain.then(() => decodeLayerInto(blob, size, context, packed, index * layerBytes)),
    Promise.resolve(),
  );
  return packed;
}

export interface TerrainArrayTexture extends BaseTexture {
  update(data: Uint8Array): void;
}

export type TerrainArrayTextureFactory = (
  scene: Scene,
  size: number,
  anisotropy?: number,
) => TerrainArrayTexture;

export interface TerrainTextureArray {
  readonly texture: BaseTexture;
  readonly isLoaded: () => boolean;
}

export type TerrainTextureArrayFactory = (
  scene: Scene,
  look: TerrainLook,
  size: number,
  anisotropy?: number,
) => TerrainTextureArray;

function createBabylonTextureArray(
  scene: Scene,
  size: number,
  anisotropy: number = DEFAULT_TERRAIN_ANISOTROPY,
): TerrainArrayTexture {
  const texture = new RawTexture2DArray(
    null,
    size,
    size,
    TERRAIN_LAYERS.length,
    Constants.TEXTUREFORMAT_RGBA,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = anisotropy;
  return texture;
}

export function createTerrainTextureArray(
  scene: Scene,
  look: TerrainLook,
  size: number,
  createTexture: TerrainArrayTextureFactory = createBabylonTextureArray,
  anisotropy: number = DEFAULT_TERRAIN_ANISOTROPY,
): TerrainTextureArray {
  let loaded = false;
  const layerBytes = size * size * RGBA_CHANNELS;
  const texture = createTexture(scene, size, anisotropy);
  const abortController = new AbortController();
  const originalDispose = texture.dispose.bind(texture);
  texture.dispose = () => {
    abortController.abort();
    originalDispose();
  };
  scene.onDisposeObservable.addOnce(() => abortController.abort());
  void Promise.all(
    TERRAIN_LAYERS.map((layer) =>
      fetchLayerBlob(terrainTextureUrl(look, layer), abortController.signal),
    ),
  )
    .then((blobs) => {
      if (scene.isDisposed || abortController.signal.aborted) return null;
      return decodeBlobsIntoPacked(blobs, size);
    })
    .then((packed) => {
      if (!packed || scene.isDisposed) return;
      texture.update(packed);
      loaded = true;
    })
    .catch((error: unknown) => {
      if (scene.isDisposed || abortController.signal.aborted) return;
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.warn(`[TerrainTextureArray] Usando textura fallback (${reason}).`);
      texture.update(new Uint8Array(layerBytes * TERRAIN_LAYERS.length).fill(FALLBACK_GREY));
      loaded = true;
    });
  return { texture, isLoaded: () => loaded };
}
