import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { describe, expect, it, vi } from 'vitest';
import { FAR_PREFETCH, FarTilePrefetchCache } from './world-far-terrain.prefetch';
import type { WorldGenFarTileResult, WorldGenPool } from './world-gen.pool';
import type { ChunkKey } from './world-hex-chunk.model';
import type { FarTerrainLevel } from './world-view-profile.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const LEVEL: FarTerrainLevel = { tileChunks: 4, cells: 4, radiusTiles: 1 };

interface QueuedFar {
  readonly tile: ChunkKey;
  readonly openCount: number;
  readonly priority: number;
  readonly onDone: (result: WorldGenFarTileResult) => void;
  readonly cancel: ReturnType<typeof vi.fn>;
}

function makePool(queued: QueuedFar[]): WorldGenPool {
  const enqueueFarTile: WorldGenPool['enqueueFarTile'] = (
    _mapId,
    _level,
    tile,
    mask,
    priority,
    onDone,
  ) => {
    const cancel = vi.fn();
    queued.push({ tile, openCount: mask.openCount, priority, onDone, cancel });
    return cancel;
  };
  return { isActive: () => true, enqueueFarTile } as unknown as WorldGenPool;
}

describe('FarTilePrefetchCache', () => {
  it('prefetches ahead along the heading with full open mask and stores ready tiles', () => {
    const cache = new FarTilePrefetchCache();
    const queued: QueuedFar[] = [];
    const pool = makePool(queued);
    const inRing = new Set(['0:0', '1:0', '-1:0', '0:1', '1:1', '-1:1', '0:-1', '1:-1', '-1:-1']);

    cache.prefetchAhead({
      pool,
      layout,
      level: LEVEL,
      center: { cx: 0, cz: 0 },
      heading: { headingX: 0, headingZ: 1, fastFlight: true },
      ringOrder: 0,
      isInRing: (id) => inRing.has(id),
    });

    expect(queued.length).toBeGreaterThan(0);
    expect(queued.length).toBeLessThanOrEqual(FAR_PREFETCH.MAX_PENDING_PER_RING);
    expect(queued.every((item) => item.openCount === LEVEL.cells * LEVEL.cells)).toBe(true);
    expect(queued.every((item) => item.priority >= FAR_PREFETCH.PRIORITY_BASE)).toBe(true);
    expect(queued.every((item) => item.tile.cz >= 2)).toBe(true);

    const first = queued[0];
    if (!first) throw new Error('expected queued tile');
    first.onDone({ surface: null, durationMs: 1 });
    expect(cache.cachedCount).toBe(1);
    const key = `${first.tile.cx}:${first.tile.cz}`;
    expect(cache.take(key)).toEqual({ surface: null, impostors: undefined });
    expect(cache.take(key)).toBeUndefined();
    cache.dispose();
  });

  it('skips planet-level rings above MAX_TILE_CHUNKS and cancels pending on dispose', () => {
    const cache = new FarTilePrefetchCache();
    const queued: QueuedFar[] = [];
    const pool = makePool(queued);
    cache.prefetchAhead({
      pool,
      layout,
      level: { tileChunks: 576, cells: 24, radiusTiles: 2 },
      center: { cx: 0, cz: 0 },
      heading: { headingX: 1, headingZ: 0 },
      ringOrder: 3,
      isInRing: () => false,
    });
    expect(queued).toHaveLength(0);

    cache.prefetchAhead({
      pool,
      layout,
      level: LEVEL,
      center: { cx: 0, cz: 0 },
      heading: { headingX: 1, headingZ: 0 },
      ringOrder: 0,
      isInRing: () => false,
    });
    expect(queued.length).toBeGreaterThan(0);
    cache.dispose();
    expect(queued.every((item) => item.cancel.mock.calls.length === 1)).toBe(true);
    expect(cache.pendingCount).toBe(0);
    expect(cache.cachedCount).toBe(0);
  });
});
