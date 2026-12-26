import type { WorldMapId } from '@covenant/shared';
import { ATLAS_MAP_CONFIG, type AtlasMapRaster } from './world-atlas-map.model';

/**
 * O mapa do mundo inteiro vem pronto: uma imagem gerada no build (`npm run world:atlas-map`) ou a
 * última pintura guardada no disco do navegador. Antes de usar, conferimos alguns pixels contra o
 * gerador atual; se o mundo mudou, a imagem é ignorada e o mapa é pintado de novo e guardado.
 */
export const ATLAS_MAP_IMAGE = {
  BAKED_DIR: '/assets/world',
  SAMPLE_COUNT: 32,
  /** Diferença máxima por canal entre a imagem e o gerador (arredondamento entre navegadores). */
  CHANNEL_TOLERANCE: 3,
  DB_NAME: 'covenant-atlas-map',
  DB_STORE: 'imagens',
  OPEN_TIMEOUT_MS: 3_000,
  IDLE_TIMEOUT_MS: 200,
} as const;

const GOLDEN_RATIO_FRACTION = 0.618_033_988_75;

export function bakedAtlasMapUrl(mapId: WorldMapId): string {
  return `${ATLAS_MAP_IMAGE.BAKED_DIR}/atlas-mapa-${mapId}.png`;
}

/** Pixels de conferência espalhados pelo mapa todo (sempre os mesmos para o mesmo tamanho). */
export function atlasSampleIndices(
  pixels: number,
  count: number = ATLAS_MAP_IMAGE.SAMPLE_COUNT,
): number[] {
  return Array.from({ length: count }, (_, index) => {
    const row = Math.floor(((index + 0.5) / count) * pixels);
    const col = Math.floor(((index * GOLDEN_RATIO_FRACTION) % 1) * pixels);
    return row * pixels + col;
  });
}

export type IdleYield = () => Promise<void>;

export const yieldToIdle: IdleYield = () =>
  new Promise((resolve) => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => resolve(), { timeout: ATLAS_MAP_IMAGE.IDLE_TIMEOUT_MS });
      return;
    }
    setTimeout(resolve, 0);
  });

function pixelMatches(raster: AtlasMapRaster, rgba: Uint8ClampedArray, index: number): boolean {
  const offset = index * ATLAS_MAP_CONFIG.RGBA_STRIDE;
  return raster
    .colorAt(index)
    .every(
      (channel, at) =>
        Math.abs(Math.round(channel) - (rgba[offset + at] ?? -1)) <=
        ATLAS_MAP_IMAGE.CHANNEL_TOLERANCE,
    );
}

/** Confere a imagem nos pixels de amostra, um por folga do navegador, parando no primeiro erro. */
export function atlasImageMatchesWorld(
  raster: AtlasMapRaster,
  rgba: Uint8ClampedArray,
  idle: IdleYield = yieldToIdle,
): Promise<boolean> {
  if (rgba.length !== raster.rgba.length) return Promise.resolve(false);
  return atlasSampleIndices(raster.view.pixels).reduce<Promise<boolean>>(
    async (previous, index) => {
      if (!(await previous)) return false;
      await idle();
      return pixelMatches(raster, rgba, index);
    },
    Promise.resolve(true),
  );
}

/** Baixa a imagem gerada no build; `null` se não existe, não decodifica ou tem outro tamanho. */
export async function loadBakedAtlasImage(
  url: string,
  pixels: number,
): Promise<Uint8ClampedArray | null> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return null;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob(), {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
    const sized = bitmap.width === pixels && bitmap.height === pixels;
    const context = sized
      ? new OffscreenCanvas(pixels, pixels).getContext('2d', { willReadFrequently: true })
      : null;
    context?.drawImage(bitmap, 0, 0);
    bitmap.close();
    return context ? context.getImageData(0, 0, pixels, pixels).data : null;
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'UnknownError';
    console.warn('[AtlasMapImage] Imagem pronta do mapa ignorada; o mapa será pintado.', {
      reason,
    });
    return null;
  }
}

export interface AtlasMapDiskCache {
  read(mapId: WorldMapId): Promise<Uint8ClampedArray | null>;
  write(mapId: WorldMapId, rgba: Uint8ClampedArray): void;
}

/** Espera um pedido do IndexedDB; qualquer falha vira `null` (o mapa só é pintado de novo). */
function settle<T>(req: IDBRequest<T> | IDBOpenDBRequest, timeoutMs?: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = timeoutMs === undefined ? null : setTimeout(() => resolve(null), timeoutMs);
    const finish = (value: T | null) => {
      if (timer !== null) clearTimeout(timer);
      resolve(value);
    };
    req.addEventListener('success', () => finish(req.result as T));
    req.addEventListener('error', () => finish(null));
    req.addEventListener('blocked', () => finish(null));
  });
}

/** Guarda a última pintura do mapa no disco do navegador; `null` sem IndexedDB. */
export async function openAtlasMapDiskCache(
  factory: IDBFactory | null = globalThis.indexedDB ?? null,
): Promise<AtlasMapDiskCache | null> {
  if (!factory) return null;
  const { DB_NAME, DB_STORE, OPEN_TIMEOUT_MS } = ATLAS_MAP_IMAGE;
  const opening = factory.open(DB_NAME, 1);
  opening.addEventListener('upgradeneeded', () => opening.result.createObjectStore(DB_STORE));
  const db = await settle<IDBDatabase>(opening, OPEN_TIMEOUT_MS);
  if (!db) return null;
  return {
    async read(mapId) {
      const stored = await settle<unknown>(
        db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(mapId),
      );
      return stored instanceof Uint8ClampedArray ? stored : null;
    },
    write(mapId, rgba) {
      db.transaction(DB_STORE, 'readwrite').objectStore(DB_STORE).put(rgba.slice(), mapId);
    },
  };
}
