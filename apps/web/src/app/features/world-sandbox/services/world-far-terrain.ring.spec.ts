import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Scene } from '@babylonjs/core/scene';
import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { buildFarTerrainTile } from './world-far-terrain.model';
import { FarTerrainRing } from './world-far-terrain.ring';
import type { WorldGenFarTileResult, WorldGenPool } from './world-gen.pool';
import type { ChunkKey } from './world-hex-chunk.model';
import type { FarTerrainLevel } from './world-view-profile.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const LEVEL: FarTerrainLevel = { tileChunks: 4, cells: 4, radiusTiles: 1 };
const nothingCovered = () => false;

interface QueuedTile {
  readonly tile: ChunkKey;
  readonly onDone: (result: WorldGenFarTileResult) => void;
  readonly cancel: ReturnType<typeof vi.fn>;
}

function fakePool(queued: QueuedTile[]): WorldGenPool {
  const enqueueFarTile: WorldGenPool['enqueueFarTile'] = (
    _mapId,
    _level,
    tile,
    _mask,
    _p,
    onDone,
  ) => {
    const cancel = vi.fn();
    queued.push({ tile, onDone, cancel });
    return cancel;
  };
  return { isActive: () => true, enqueueFarTile } as unknown as WorldGenPool;
}

function setup(withPool: boolean) {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const material = new StandardMaterial('terrain', scene);
  const queued: QueuedTile[] = [];
  const changed: ChunkKey[] = [];
  const ring = new FarTerrainRing(
    { scene, layout, material, pool: withPool ? fakePool(queued) : null },
    LEVEL,
    nothingCovered,
    (chunk) => changed.push(chunk),
    0,
  );
  const answer = (entry: QueuedTile) =>
    entry.onDone({
      surface: buildFarTerrainTile(layout, LEVEL, entry.tile, nothingCovered),
    } as WorldGenFarTileResult);
  return {
    ring,
    queued,
    changed,
    answer,
    dispose: () => {
      ring.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}

describe('FarTerrainRing', () => {
  it('builds every tile around the player at once without workers', () => {
    const { ring, changed, dispose } = setup(false);
    ring.follow({ cx: 0, cz: 0 });
    expect(changed).toHaveLength(9);
    expect(changed).toContainEqual({ cx: -4, cz: 4 });
    const result = ring.step(Number.POSITIVE_INFINITY);
    expect(result.applied).toBe(9);
    expect(ring.count()).toBe(9);
    dispose();
  });

  it('sends tiles to the workers and applies their answers within the budget', () => {
    const { ring, queued, answer, dispose } = setup(true);
    ring.follow({ cx: 0, cz: 0 });
    expect(ring.step(1).applied).toBe(0);
    expect(queued).toHaveLength(9);
    for (const entry of queued) answer(entry);
    expect(ring.step(2).applied).toBe(2);
    expect(ring.count()).toBe(2);
    expect(ring.unsettledTiles()).toHaveLength(7);
    expect(ring.unsettledTiles().every((tile) => !tile.hasMesh)).toBe(true);
    expect(ring.tileChunks).toBe(4);
    ring.step(Number.POSITIVE_INFINITY);
    expect(ring.unsettledTiles()).toEqual([]);
    dispose();
  });

  it('drops a worker answer that a newer change made stale', () => {
    const { ring, queued, answer, dispose } = setup(true);
    ring.follow({ cx: 0, cz: 0 });
    ring.step(0);
    const first = queued[0];
    if (!first) throw new Error('expected a queued tile');
    ring.markChunkChanged({ cx: first.tile.cx * 4, cz: first.tile.cz * 4 });
    ring.step(0);
    expect(first.cancel).toHaveBeenCalled();
    answer(first);
    expect(ring.step(Number.POSITIVE_INFINITY).applied).toBe(0);
    dispose();
  });

  it('drops a stale worker answer queued before eviction when the player re-enters the tile', () => {
    const { ring, queued, answer, dispose } = setup(true);
    ring.follow({ cx: 0, cz: 0 });
    ring.step(0);
    const oldEntry = queued.find((entry) => entry.tile.cx === -1 && entry.tile.cz === -1);
    if (!oldEntry) throw new Error('expected evicted tile');
    answer(oldEntry);
    ring.follow({ cx: 20, cz: 20 });
    ring.follow({ cx: 0, cz: 0 });
    ring.step(0);
    expect(ring.step(Number.POSITIVE_INFINITY).applied).toBe(0);
    dispose();
  });

  it('covers only chunks inside its tiles after it follows the player', () => {
    const { ring, dispose } = setup(false);
    expect(ring.covers(0, 0)).toBe(false);
    ring.follow({ cx: 0, cz: 0 });
    expect(ring.covers(5, -3)).toBe(true);
    expect(ring.covers(9, 0)).toBe(false);
    dispose();
  });

  it('keeps a tile that left the ring on screen until it is released', () => {
    const { ring, dispose } = setup(false);
    ring.follow({ cx: 0, cz: 0 });
    ring.step(Number.POSITIVE_INFINITY);
    const scene = (ring as unknown as { context: { scene: Scene } }).context.scene;
    const before = scene.meshes.length;
    ring.follow({ cx: 4, cz: 0 });
    expect(ring.count()).toBe(6);
    expect(scene.meshes).toHaveLength(before);
    ring.retired.release();
    expect(scene.meshes).toHaveLength(before - 3);
    dispose();
  });

  it('lets the outer ring keep a new tile area until its mesh arrives, then hands it over', () => {
    const { ring, queued, changed, answer, dispose } = setup(true);
    ring.follow({ cx: 0, cz: 0 });
    ring.step(Number.POSITIVE_INFINITY);
    expect(ring.covers(5, 0)).toBe(true);
    ring.follow({ cx: 4, cz: 0 });
    ring.step(Number.POSITIVE_INFINITY);
    expect(ring.covers(9, 0)).toBe(false);
    changed.length = 0;
    const fresh = queued.find((entry) => entry.tile.cx === 2 && entry.tile.cz === 0);
    if (!fresh) throw new Error('expected the new tile in the workers');
    answer(fresh);
    ring.step(Number.POSITIVE_INFINITY);
    expect(ring.covers(9, 0)).toBe(true);
    expect(changed.length).toBeGreaterThan(0);
    dispose();
  });

  it('coalesces mask rebuilds when a tile already has a mesh covering the ground', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const { ring, queued, answer, dispose } = setup(true);
    try {
      ring.follow({ cx: 0, cz: 0 });
      ring.step(0);
      const target = queued.find((entry) => entry.tile.cx === 0 && entry.tile.cz === 0);
      if (!target) throw new Error('expected center tile');
      answer(target);
      ring.step(Number.POSITIVE_INFINITY);
      const before = queued.length;

      ring.markChunkChanged({ cx: 0, cz: 0 });
      ring.markChunkChanged({ cx: 1, cz: 0 });
      ring.step(0);
      expect(queued).toHaveLength(before);
      expect(ring.isSettled()).toBe(false);

      now.mockReturnValue(1_200);
      ring.step(0);
      expect(queued).toHaveLength(before + 1);
    } finally {
      now.mockRestore();
      dispose();
    }
  });

  it('applies prefetched open tiles immediately without re-enqueuing to workers', () => {
    const { ring, queued, answer, dispose } = setup(true);
    ring.follow({ cx: 0, cz: 0 });
    ring.step(0);
    const beforePrefetch = queued.length;

    ring.prefetchAhead({ headingX: 1, headingZ: 0 });
    const prefetchedTile = queued.find((entry) => entry.tile.cx === 2 && entry.tile.cz === 0);
    expect(prefetchedTile).toBeDefined();
    if (!prefetchedTile) throw new Error('expected prefetched tile');
    answer(prefetchedTile);
    for (const entry of queued.slice(beforePrefetch)) {
      if (entry !== prefetchedTile) answer(entry);
    }
    const askedBeforeMove = queued.length;

    ring.follow({ cx: 4, cz: 0 });
    ring.step(Number.POSITIVE_INFINITY);
    // O tile 2:0 entrou e já aplicou usando o prefetch, sem novo pedido para ele.
    const reasked = queued
      .slice(askedBeforeMove)
      .filter((entry) => entry.tile.cx === 2 && entry.tile.cz === 0);
    expect(reasked).toHaveLength(0);
    dispose();
  });

  it('discards a prefetched open tile and regenerates when the inner ring covers part of it', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const material = new StandardMaterial('terrain', scene);
    const queued: QueuedTile[] = [];
    const ring = new FarTerrainRing(
      { scene, layout, material, pool: fakePool(queued) },
      LEVEL,
      (cx, cz) => cx === 8 && cz === 0,
      () => undefined,
      0,
    );
    ring.follow({ cx: 0, cz: 0 });
    ring.step(0);
    ring.prefetchAhead({ headingX: 1, headingZ: 0 });
    const prefetchedTile = queued.find((entry) => entry.tile.cx === 2 && entry.tile.cz === 0);
    if (!prefetchedTile) throw new Error('expected prefetched tile');
    prefetchedTile.onDone({
      surface: buildFarTerrainTile(layout, LEVEL, prefetchedTile.tile, nothingCovered),
    } as WorldGenFarTileResult);
    const askedBeforeMove = queued.length;

    ring.follow({ cx: 4, cz: 0 });
    ring.step(0);
    const reasked = queued
      .slice(askedBeforeMove)
      .filter((entry) => entry.tile.cx === 2 && entry.tile.cz === 0);
    expect(reasked).toHaveLength(1);
    ring.dispose();
    scene.dispose();
    engine.dispose();
  });
});
