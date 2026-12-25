import { DEFAULT_WORLD_MAP_ID } from '@covenant/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  WORLD_GEN_CACHE,
  type WorldGenCacheStore,
  executeWithCache,
  responseBytes,
  worldGenCacheKey,
} from './world-gen.cache.model';
import type { WorldGenRequest, WorldGenResponse } from './world-gen.protocol';

const chunk: WorldGenRequest = {
  id: 7,
  kind: 'chunk',
  mapId: DEFAULT_WORLD_MAP_ID,
  key: { cx: 3, cz: -2 },
};
const level = { tileChunks: 16, cells: 64, radiusTiles: 3 };
const far = (mask: number[]): WorldGenRequest => ({
  id: 8,
  kind: 'farTile',
  mapId: DEFAULT_WORLD_MAP_ID,
  level,
  tile: { cx: 1, cz: 2 },
  openMask: new Uint8Array(mask),
  openCount: mask.filter(Boolean).length,
});
const grass: WorldGenRequest = {
  id: 9,
  kind: 'grassTile',
  mapId: DEFAULT_WORLD_MAP_ID,
  tile: { tx: 1, tz: 1 },
  tier: 'ultra',
  ring: 'near',
};

function chunkResponse(id: number): WorldGenResponse {
  return {
    id,
    kind: 'chunk',
    durationMs: 250,
    surface: {
      positions: new Float32Array(6),
      normals: new Float32Array(6),
      indices: new Uint32Array(3),
      splat: [new Float32Array(8)],
    } as never,
    heightField: { heights: new Float32Array(4) } as never,
    scenery: [],
  };
}

function mapStore() {
  const data = new Map<string, WorldGenResponse>();
  const store: WorldGenCacheStore = {
    read: vi.fn((key: string) => Promise.resolve(data.get(key))),
    write: vi.fn((key: string, value: WorldGenResponse) => {
      data.set(key, value);
    }),
  };
  return { data, store };
}

describe('world gen cache', () => {
  it('keys chunks and far tiles, with the open mask, and leaves grass out', () => {
    expect(worldGenCacheKey(chunk)).toBe(`chunk|${DEFAULT_WORLD_MAP_ID}|3,-2`);
    const a = worldGenCacheKey(far([1, 0, 1, 1]));
    expect(a).toContain('far|');
    expect(a).toContain('16x64|1,2|3:');
    expect(worldGenCacheKey(far([1, 1, 0, 1]))).not.toBe(a);
    expect(worldGenCacheKey(far([1, 0, 1, 1]))).toBe(a);
    expect(worldGenCacheKey(grass)).toBeNull();
  });

  it('generates once, then serves the stored result with the new job id', async () => {
    const { store } = mapStore();
    const execute = vi.fn(() => chunkResponse(7));
    const first = await executeWithCache(chunk, store, execute);
    expect(first.kind).toBe('chunk');
    expect(store.write).toHaveBeenCalledWith(expect.any(String), first, responseBytes(first));
    const again = await executeWithCache({ ...chunk, id: 42 }, store, execute);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(again.id).toBe(42);
    expect(again.kind).toBe('chunk');
  });

  it('just generates without a store, for grass, and when reading fails or hangs', async () => {
    vi.useFakeTimers();
    const execute = vi.fn(() => chunkResponse(7));
    await executeWithCache(chunk, null, execute);
    const { store } = mapStore();
    await executeWithCache(grass, store, () => ({
      id: 9,
      kind: 'error',
      durationMs: 0,
      message: 'x',
    }));
    expect(store.read).not.toHaveBeenCalled();
    const broken: WorldGenCacheStore = {
      read: () => Promise.reject(new Error('quota')),
      write: () => {
        throw new Error('quota');
      },
    };
    await executeWithCache(chunk, broken, execute);
    const hanging: WorldGenCacheStore = {
      read: () => new Promise(() => undefined),
      write: vi.fn(),
    };
    const pending = executeWithCache(chunk, hanging, execute);
    await vi.advanceTimersByTimeAsync(WORLD_GEN_CACHE.READ_TIMEOUT_MS);
    await pending;
    expect(execute).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });

  it('does not store failed jobs', async () => {
    const { store } = mapStore();
    await executeWithCache(chunk, store, () => ({
      id: 7,
      kind: 'error',
      durationMs: 0,
      message: 'x',
    }));
    expect(store.write).not.toHaveBeenCalled();
  });
});
