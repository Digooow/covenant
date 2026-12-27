import { Constants } from '@babylonjs/core/Engines/constants';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { RawTexture2DArray } from '@babylonjs/core/Materials/Textures/rawTexture2DArray';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { KhronosTextureContainer2 } from '@babylonjs/core/Misc/khronosTextureContainer2';
import type { Scene } from '@babylonjs/core/scene';
import { ensureSelfHostedKtx2 } from '../../../core/engine-ports/babylon-stage.util';
import { TERRAIN_LAYERS, type TerrainLook } from './world-terrain-layers';
import {
  type DecodedKtx2Layer,
  type PackedTerrainKtx2,
  TERRAIN_TEXTURE_FORMAT,
  createTerrainArrayTextureFromPacked,
  packKtx2MipLevels,
} from './world-terrain-ktx2.util';

export const DEFAULT_TERRAIN_ANISOTROPY = 4;
const FALLBACK_GREY = 150;
const RGBA_CHANNELS = 4;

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

export type TerrainKtx2Decoder = (
  scene: Scene,
  data: Uint8Array,
  signal: AbortSignal,
) => Promise<DecodedKtx2Layer>;

function resolveAbsoluteUrl(url: string): string {
  const origin = globalThis.location?.origin;
  if (/^https?:\/\//i.test(url) || url.startsWith('/')) {
    return origin ? new URL(url, origin).href : url;
  }
  // App usa `<base href="/">`: URLs relativas (`assets/...`) devem resolver na raiz.
  return origin ? new URL(`/${url}`, origin).href : url;
}

async function fetchKtx2Bytes(url: string, signal: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(resolveAbsoluteUrl(url), { signal });
  if (!response.ok) throw new Error(`Textura de terreno indisponivel: ${url}`);
  return new Uint8Array(await response.arrayBuffer());
}

const defaultKtx2Decoder: TerrainKtx2Decoder = async (scene, data, signal) => {
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  ensureSelfHostedKtx2();
  const container = new KhronosTextureContainer2(scene.getEngine());
  const decoded = await container._decodeAsync(data, undefined, true);
  if (decoded.errors) {
    throw new Error(`Falha ao transcodificar KTX2 do terreno: ${decoded.errors}`);
  }
  return decoded;
};

function createPlaceholderTexture(scene: Scene, anisotropy: number): TerrainArrayTexture {
  const texture = new RawTexture2DArray(
    null,
    1,
    1,
    TERRAIN_LAYERS.length,
    Constants.TEXTUREFORMAT_RGBA,
    scene,
    false,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = anisotropy;
  return texture;
}

function createFallbackTexture(
  scene: Scene,
  size: number,
  anisotropy: number,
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

async function loadPackedTerrainKtx2(
  scene: Scene,
  urls: readonly string[],
  maxSize: number,
  signal: AbortSignal,
  decodeKtx2: TerrainKtx2Decoder,
): Promise<PackedTerrainKtx2> {
  const layers = await Promise.all(
    urls.map(async (url) => {
      const bytes = await fetchKtx2Bytes(url, signal);
      if (!KhronosTextureContainer2.IsValid(bytes)) {
        throw new Error(`Arquivo KTX2 invalido: ${url}`);
      }
      return decodeKtx2(scene, bytes, signal);
    }),
  );
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  return packKtx2MipLevels(layers, maxSize);
}

export interface TerrainTextureArrayOptions {
  readonly anisotropy?: number;
  readonly createTexture?: TerrainArrayTextureFactory;
  readonly createPackedTexture?: (
    scene: Scene,
    packed: PackedTerrainKtx2,
    anisotropy: number,
  ) => BaseTexture;
  readonly decodeKtx2?: TerrainKtx2Decoder;
  readonly onLoaded?: () => void;
}

function buildGreyFallback(
  scene: Scene,
  size: number,
  anisotropy: number,
  customFactory: TerrainArrayTextureFactory | undefined,
  activeTexture: BaseTexture,
): BaseTexture | null {
  const grey = new Uint8Array(size * size * RGBA_CHANNELS * TERRAIN_LAYERS.length).fill(
    FALLBACK_GREY,
  );
  if (customFactory) {
    (activeTexture as TerrainArrayTexture).update(grey);
    return null;
  }
  const fallback = createFallbackTexture(scene, size, anisotropy);
  fallback.update(grey);
  return fallback;
}

function createDisposeTracker(
  activeRef: { texture: BaseTexture },
  abortController: AbortController,
) {
  let disposed = false;
  const placeholderDispose = activeRef.texture.dispose.bind(activeRef.texture);
  const attach = (tex: BaseTexture): void => {
    const originalDispose = tex.dispose.bind(tex);
    tex.dispose = () => {
      disposed = true;
      abortController.abort();
      originalDispose();
    };
  };
  attach(activeRef.texture);
  return {
    isDisposed: () => disposed,
    dispose: () => {
      disposed = true;
      abortController.abort();
    },
    swap: (next: BaseTexture) => {
      activeRef.texture = next;
      attach(next);
      placeholderDispose();
    },
  };
}

export function createTerrainTextureArray(
  scene: Scene,
  look: TerrainLook,
  size: number,
  createTexture?: TerrainArrayTextureFactory,
  anisotropy: number = DEFAULT_TERRAIN_ANISOTROPY,
  options: TerrainTextureArrayOptions = {},
): TerrainTextureArray {
  let loaded = false;
  const effectiveAniso = options.anisotropy ?? anisotropy;
  const customFactory = options.createTexture ?? createTexture;
  const buildPacked = options.createPackedTexture ?? createTerrainArrayTextureFromPacked;
  const decodeKtx2 = options.decodeKtx2 ?? defaultKtx2Decoder;
  const abortController = new AbortController();
  const activeRef = {
    texture: customFactory
      ? customFactory(scene, size, effectiveAniso)
      : createPlaceholderTexture(scene, effectiveAniso),
  };
  const tracker = createDisposeTracker(activeRef, abortController);
  scene.onDisposeObservable.addOnce(() => tracker.dispose());

  const urls = TERRAIN_LAYERS.map((layer) => terrainTextureUrl(look, layer));
  void loadPackedTerrainKtx2(scene, urls, size, abortController.signal, decodeKtx2)
    .then((packed) => {
      if (tracker.isDisposed() || scene.isDisposed || abortController.signal.aborted) return;
      if (customFactory) {
        const baseMip = packed.mipmaps[0];
        if (!baseMip) throw new Error('Mipmap base KTX2 ausente.');
        (activeRef.texture as TerrainArrayTexture).update(baseMip.data);
      } else {
        tracker.swap(buildPacked(scene, packed, effectiveAniso));
      }
      loaded = true;
      options.onLoaded?.();
    })
    .catch((error: unknown) => {
      if (tracker.isDisposed() || scene.isDisposed || abortController.signal.aborted) return;
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.warn(`[TerrainTextureArray] Usando textura fallback (${reason}).`);
      const next = buildGreyFallback(scene, size, effectiveAniso, customFactory, activeRef.texture);
      if (next) tracker.swap(next);
      loaded = true;
      options.onLoaded?.();
    });

  return {
    get texture() {
      return activeRef.texture;
    },
    isLoaded: () => loaded,
  };
}
