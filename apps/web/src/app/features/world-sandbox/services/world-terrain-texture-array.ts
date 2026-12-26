import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture2DArray } from '@babylonjs/core/Materials/Textures/rawTexture2DArray';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { TERRAIN_LAYERS, type TerrainLook } from './world-terrain-layers';
import {
  TERRAIN_TEXTURE_RGBA_CHANNELS,
  decodeTerrainBlobsIntoPacked,
  fetchTerrainLayerBlob,
} from './world-terrain-texture-decode.util';
import type {
  TerrainTextureWorkerRequest,
  TerrainTextureWorkerResponse,
} from './world-terrain-texture.worker';

const TERRAIN_TEXTURE_FORMAT = 'webp';
export const DEFAULT_TERRAIN_ANISOTROPY = 4;
const FALLBACK_GREY = 150;

export function terrainTextureUrl(
  look: TerrainLook,
  layer: (typeof TERRAIN_LAYERS)[number],
): string {
  return `${look.textureRoot}/tex_terreno_${look.textureFor[layer]}.${TERRAIN_TEXTURE_FORMAT}`;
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

export type TerrainTextureWorkerFactory = () => Worker | null;

const defaultWorkerFactory: TerrainTextureWorkerFactory = () =>
  typeof Worker === 'function' &&
  typeof OffscreenCanvas === 'function' &&
  Boolean(globalThis.location?.href)
    ? new Worker(new URL('./world-terrain-texture.worker', import.meta.url), { type: 'module' })
    : null;

function resolveAbsoluteUrl(url: string): string {
  const origin = globalThis.location?.origin;
  if (/^https?:\/\//i.test(url) || url.startsWith('/')) {
    return origin ? new URL(url, origin).href : url;
  }
  // App usa `<base href="/">`: URLs relativas (`assets/...`) devem resolver na raiz, não em `/mundo/...`.
  return origin ? new URL(`/${url}`, origin).href : url;
}

function resolveAbsoluteUrls(urls: readonly string[]): string[] {
  return urls.map((url) => resolveAbsoluteUrl(url));
}

function decodeViaWorker(
  worker: Worker,
  urls: readonly string[],
  size: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (cb: () => void): void => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      worker.terminate();
      cb();
    };
    const onAbort = (): void => finish(() => reject(new DOMException('Aborted', 'AbortError')));
    signal.addEventListener('abort', onAbort, { once: true });
    worker.addEventListener('message', (event: MessageEvent<TerrainTextureWorkerResponse>) => {
      const data = event.data;
      if (data.ok) finish(() => resolve(data.packed));
      else finish(() => reject(new Error(data.reason)));
    });
    worker.addEventListener('error', (event) => {
      finish(() => reject(new Error(event.message || 'TerrainTextureWorkerError')));
    });
    const request: TerrainTextureWorkerRequest = { urls: resolveAbsoluteUrls(urls), size };
    worker.postMessage(request);
  });
}

async function decodeOnMainThread(
  urls: readonly string[],
  size: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const blobs = await Promise.all(urls.map((url) => fetchTerrainLayerBlob(url, signal)));
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  return decodeTerrainBlobsIntoPacked(blobs, size);
}

async function loadPackedTerrainLayers(
  urls: readonly string[],
  size: number,
  signal: AbortSignal,
  createWorker: TerrainTextureWorkerFactory,
): Promise<Uint8Array> {
  let worker: Worker | null = null;
  try {
    worker = createWorker();
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'UnknownError';
    console.debug(`[TerrainTextureArray] Worker indisponível, decodificando na main (${reason}).`);
  }
  if (!worker) return decodeOnMainThread(urls, size, signal);
  try {
    return await decodeViaWorker(worker, urls, size, signal);
  } catch (error) {
    if (signal.aborted) throw error;
    const reason = error instanceof Error ? error.message : 'UnknownError';
    console.warn(`[TerrainTextureArray] Fallback para decodificação principal (${reason}).`);
    return decodeOnMainThread(urls, size, signal);
  }
}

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
  createWorker: TerrainTextureWorkerFactory = defaultWorkerFactory,
): TerrainTextureArray {
  let loaded = false;
  const layerBytes = size * size * TERRAIN_TEXTURE_RGBA_CHANNELS;
  const texture = createTexture(scene, size, anisotropy);
  const abortController = new AbortController();
  const originalDispose = texture.dispose.bind(texture);
  texture.dispose = () => {
    abortController.abort();
    originalDispose();
  };
  scene.onDisposeObservable.addOnce(() => abortController.abort());
  const urls = TERRAIN_LAYERS.map((layer) => terrainTextureUrl(look, layer));
  void loadPackedTerrainLayers(urls, size, abortController.signal, createWorker)
    .then((packed) => {
      if (scene.isDisposed || abortController.signal.aborted) return;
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
