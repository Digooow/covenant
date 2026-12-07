import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture2DArray } from '@babylonjs/core/Materials/Textures/rawTexture2DArray';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { TERRAIN_LAYERS, type TerrainLook } from './world-terrain-layers';

export const TERRAIN_TEXTURE_FORMAT = 'webp';
const RGBA_CHANNELS = 4;
const TERRAIN_ANISOTROPY = 8;
const FALLBACK_GREY = 150;

export function terrainTextureUrl(
  look: TerrainLook,
  layer: (typeof TERRAIN_LAYERS)[number],
): string {
  return `${look.textureRoot}/tex_terreno_${look.textureFor[layer]}.${TERRAIN_TEXTURE_FORMAT}`;
}

async function decodeLayerPixels(url: string, size: number): Promise<Uint8ClampedArray> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Textura de terreno indisponível: ${url}`);
  const bitmap = await createImageBitmap(await response.blob(), {
    resizeWidth: size,
    resizeHeight: size,
    resizeQuality: 'high',
  });
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D indisponível para montar as texturas do terreno.');
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return context.getImageData(0, 0, size, size).data;
}

export interface TerrainArrayTexture extends BaseTexture {
  update(data: Uint8Array): void;
}

export type TerrainArrayTextureFactory = (scene: Scene, size: number) => TerrainArrayTexture;

export interface TerrainTextureArray {
  readonly texture: BaseTexture;
  readonly isLoaded: () => boolean;
}

export type TerrainTextureArrayFactory = (
  scene: Scene,
  look: TerrainLook,
  size: number,
) => TerrainTextureArray;

function createBabylonTextureArray(scene: Scene, size: number): TerrainArrayTexture {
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
  texture.anisotropicFilteringLevel = TERRAIN_ANISOTROPY;
  return texture;
}

export function createTerrainTextureArray(
  scene: Scene,
  look: TerrainLook,
  size: number,
  createTexture: TerrainArrayTextureFactory = createBabylonTextureArray,
): TerrainTextureArray {
  let loaded = false;
  const layerBytes = size * size * RGBA_CHANNELS;
  const texture = createTexture(scene, size);
  void Promise.all(
    TERRAIN_LAYERS.map((layer) => decodeLayerPixels(terrainTextureUrl(look, layer), size)),
  )
    .then((layers) => {
      if (scene.isDisposed) return;
      const packed = new Uint8Array(layerBytes * layers.length);
      layers.forEach((pixels, index) => packed.set(pixels, index * layerBytes));
      texture.update(packed);
      loaded = true;
    })
    .catch(() => {
      if (scene.isDisposed) return;
      texture.update(new Uint8Array(layerBytes * TERRAIN_LAYERS.length).fill(FALLBACK_GREY));
      loaded = true;
    });
  return { texture, isLoaded: () => loaded };
}
