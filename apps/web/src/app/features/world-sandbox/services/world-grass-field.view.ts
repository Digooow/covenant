import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier, WorldMapLayout } from '@covenant/shared';
import type { WorldGenPool } from './world-gen.pool';
import type { GrassRingName } from './world-gen.protocol';
import {
  type GrassRing,
  type StoredGrassTile,
  type WantedTile,
  createGrassRings,
  sectorKeyFor,
  wantedTiles,
} from './world-grass-rings.view';
import { syncNearSpeciesFlowers, syncSectorMeshes } from './world-grass-sectors.view';
import { type TileKey, type TileScatter, scatterGrassTile } from './world-grass-scatter.model';

export { tilesAround } from './world-grass-rings.view';

export const GRASS_STREAMING = {
  BUILDS_PER_FRAME: 2,
  ASYNC_APPLIES_PER_FRAME: 8,
  ASYNC_APPLIES_LITE_PER_FRAME: 3,
  DIRTY_SECTORS_PER_FRAME: 4,
  DIRTY_SECTORS_LITE_PER_FRAME: 1,
  PRIME_RADIUS_M: 32,
  CORNER_SHARE: 0.71,
  SECTOR_TILES: 4,
  MIN_MOVE_RECOMPUTE_M: 0.75,
  GRASS_PRIORITY_BASE: 50,
} as const;

const SECTOR_TILES_BY_RING: Readonly<Record<GrassRingName, number>> = {
  near: 4,
  far: 2,
  horizon: 2,
};

interface ReadyGrassTile {
  readonly key: string;
  readonly ring: GrassRing;
  readonly tile: TileKey;
  readonly scatter: TileScatter;
}

export interface GrassField {
  readonly prime?: (x: number, z: number) => void;
  readonly update: (x: number, z: number) => void;
  readonly tileCount: () => number;
  readonly dispose: () => void;
}

interface GrassFieldState {
  readonly scene: Scene;
  readonly layout: WorldMapLayout;
  readonly tier: HardwareTier;
  readonly rings: readonly GrassRing[];
  readonly tiles: Map<string, StoredGrassTile>;
  readonly sectorTiles: Map<string, Set<StoredGrassTile>>;
  readonly nearTiles: Set<StoredGrassTile>;
  readonly sectorMeshes: Map<string, Map<string, Mesh>>;
  readonly sectorRings: Map<string, GrassRing>;
  readonly nearFlowerMeshes: Map<string, Mesh>;
  readonly dirtySectors: Set<string>;
  readonly pending: Map<string, () => void>;
  readonly ready: ReadyGrassTile[];
  nearFlowersDirty: boolean;
  lastScanX: number;
  lastScanZ: number;
  cachedWanted: { readonly ring: GrassRing; readonly entries: WantedTile[] }[];
  cachedWantedKeys: Set<string>;
}

function storeGrassTile(
  state: GrassFieldState,
  ring: GrassRing,
  key: string,
  tile: TileKey,
  scatter: TileScatter,
): void {
  const prev = state.tiles.get(key);
  if (prev) {
    state.sectorTiles.get(prev.sectorKey)?.delete(prev);
    state.nearTiles.delete(prev);
  }
  const sectorKey = sectorKeyFor(ring.name, tile, SECTOR_TILES_BY_RING[ring.name]);
  const entry: StoredGrassTile = { ring, tile, sectorKey, scatter };
  state.tiles.set(key, entry);
  let members = state.sectorTiles.get(sectorKey);
  if (!members) {
    members = new Set();
    state.sectorTiles.set(sectorKey, members);
  }
  members.add(entry);
  state.sectorRings.set(sectorKey, ring);
  state.dirtySectors.add(sectorKey);
  if (ring.name === 'near') {
    state.nearTiles.add(entry);
    state.nearFlowersDirty = true;
  }
}

function dropGrassTile(state: GrassFieldState, key: string): void {
  const existing = state.tiles.get(key);
  if (!existing) return;
  state.tiles.delete(key);
  const members = state.sectorTiles.get(existing.sectorKey);
  members?.delete(existing);
  if (members?.size === 0) state.sectorTiles.delete(existing.sectorKey);
  state.dirtySectors.add(existing.sectorKey);
  if (existing.ring.name === 'near') {
    state.nearTiles.delete(existing);
    state.nearFlowersDirty = true;
  }
}

function flushOneSector(state: GrassFieldState, sectorKey: string): void {
  state.dirtySectors.delete(sectorKey);
  const members = state.sectorTiles.get(sectorKey);
  const ring = state.sectorRings.get(sectorKey);
  const existing = state.sectorMeshes.get(sectorKey);
  if (!members || members.size === 0 || !ring) {
    if (existing) {
      for (const mesh of existing.values()) mesh.dispose();
    }
    state.sectorMeshes.delete(sectorKey);
    state.sectorRings.delete(sectorKey);
    return;
  }
  const map = existing ?? new Map<string, Mesh>();
  state.sectorMeshes.set(sectorKey, map);
  syncSectorMeshes(state.scene, sectorKey, ring, [...members], map);
}

function flushDirtySectors(state: GrassFieldState, limit: number): void {
  let flushedSectors = 0;
  const batchKeys: string[] = [];
  for (const key of state.dirtySectors) {
    if (batchKeys.length >= limit) break;
    batchKeys.push(key);
  }
  for (const sectorKey of batchKeys) {
    flushOneSector(state, sectorKey);
    flushedSectors += 1;
  }
  const near = state.rings[0];
  const flushAll = !Number.isFinite(limit);
  if (state.nearFlowersDirty && near && (flushAll || flushedSectors === 0)) {
    state.nearFlowersDirty = false;
    syncNearSpeciesFlowers(state.scene, near, [...state.nearTiles], state.nearFlowerMeshes);
  }
}

function refreshWanted(state: GrassFieldState, x: number, z: number): void {
  if (
    state.cachedWanted.length > 0 &&
    Math.hypot(x - state.lastScanX, z - state.lastScanZ) < GRASS_STREAMING.MIN_MOVE_RECOMPUTE_M
  ) {
    return;
  }
  state.lastScanX = x;
  state.lastScanZ = z;
  state.cachedWanted = state.rings.map((ring) => ({
    ring,
    entries: wantedTiles(ring, x, z, GRASS_STREAMING.CORNER_SHARE),
  }));
  state.cachedWantedKeys = new Set(
    state.cachedWanted.flatMap(({ entries }) => entries.map((e) => e.key)),
  );
}

function enqueueGrassTiles(state: GrassFieldState, activePool: WorldGenPool): void {
  for (const { ring, entries } of state.cachedWanted) {
    for (const entry of entries) {
      if (state.tiles.has(entry.key) || state.pending.has(entry.key)) continue;
      const priority = GRASS_STREAMING.GRASS_PRIORITY_BASE + ring.ringIndex * 40 + entry.distance;
      const cancel = activePool.enqueueGrassTile(
        state.layout.mapId,
        entry.tile,
        state.tier,
        ring.name,
        priority,
        (res) => {
          state.pending.delete(entry.key);
          if (!state.tiles.has(entry.key)) {
            state.ready.push({ key: entry.key, ring, tile: entry.tile, scatter: res.scatter });
          }
        },
      );
      state.pending.set(entry.key, cancel);
    }
  }
}

function updateGrassAsync(state: GrassFieldState, activePool: WorldGenPool): void {
  const applyLimit =
    state.tier === 'lite'
      ? GRASS_STREAMING.ASYNC_APPLIES_LITE_PER_FRAME
      : GRASS_STREAMING.ASYNC_APPLIES_PER_FRAME;
  let applied = 0;
  while (applied < applyLimit && state.ready.length > 0) {
    const next = state.ready.shift();
    if (!next || state.tiles.has(next.key) || !state.cachedWantedKeys.has(next.key)) continue;
    storeGrassTile(state, next.ring, next.key, next.tile, next.scatter);
    applied += 1;
  }
  enqueueGrassTiles(state, activePool);
  for (const [key, cancel] of state.pending) {
    if (!state.cachedWantedKeys.has(key)) {
      cancel();
      state.pending.delete(key);
    }
  }
}

function updateGrassSync(state: GrassFieldState): void {
  let budget: number = GRASS_STREAMING.BUILDS_PER_FRAME;
  for (const { ring, entries } of state.cachedWanted) {
    for (const entry of entries) {
      if (budget === 0) break;
      if (state.tiles.has(entry.key)) continue;
      storeGrassTile(
        state,
        ring,
        entry.key,
        entry.tile,
        scatterGrassTile(state.layout, entry.tile, ring.profile),
      );
      budget -= 1;
    }
  }
}

function disposeGrassField(state: GrassFieldState): void {
  for (const cancel of state.pending.values()) cancel();
  state.pending.clear();
  state.ready.length = 0;
  for (const map of state.sectorMeshes.values()) {
    for (const mesh of map.values()) mesh.dispose();
  }
  state.sectorMeshes.clear();
  state.sectorRings.clear();
  state.sectorTiles.clear();
  state.nearTiles.clear();
  for (const mesh of state.nearFlowerMeshes.values()) mesh.dispose();
  state.nearFlowerMeshes.clear();
  state.tiles.clear();
  state.dirtySectors.clear();
  const materials = state.rings.flatMap((ring) => [
    ...Object.values(ring.kits).map((kit) => kit.material),
    ...(ring.speciesFlowerKits ?? []).map((kit) => kit.material),
  ]);
  for (const material of new Set(materials)) material.dispose();
}

function primeGrassField(state: GrassFieldState, x: number, z: number, pool?: WorldGenPool): void {
  refreshWanted(state, x, z);
  const near = state.rings[0];
  if (near) {
    for (const entry of wantedTiles(near, x, z, GRASS_STREAMING.CORNER_SHARE)) {
      if (entry.distance > GRASS_STREAMING.PRIME_RADIUS_M || state.tiles.has(entry.key)) continue;
      storeGrassTile(
        state,
        near,
        entry.key,
        entry.tile,
        scatterGrassTile(state.layout, entry.tile, near.profile),
      );
    }
    flushDirtySectors(state, Number.POSITIVE_INFINITY);
  }
  if (pool?.isActive()) updateGrassAsync(state, pool);
}

export function createGrassField(
  scene: Scene,
  layout: WorldMapLayout,
  tier: HardwareTier,
  pool?: WorldGenPool,
): GrassField {
  const state: GrassFieldState = {
    scene,
    layout,
    tier,
    rings: createGrassRings(scene, tier),
    tiles: new Map(),
    sectorTiles: new Map(),
    nearTiles: new Set(),
    sectorMeshes: new Map(),
    sectorRings: new Map(),
    nearFlowerMeshes: new Map(),
    dirtySectors: new Set(),
    pending: new Map(),
    ready: [],
    nearFlowersDirty: false,
    lastScanX: Number.NaN,
    lastScanZ: Number.NaN,
    cachedWanted: [],
    cachedWantedKeys: new Set(),
  };
  const asyncDirtyLimit =
    tier === 'lite'
      ? GRASS_STREAMING.DIRTY_SECTORS_LITE_PER_FRAME
      : GRASS_STREAMING.DIRTY_SECTORS_PER_FRAME;
  return {
    prime: (x, z) => primeGrassField(state, x, z, pool),
    update: (x, z) => {
      refreshWanted(state, x, z);
      const asyncMode = Boolean(pool?.isActive());
      if (asyncMode && pool) updateGrassAsync(state, pool);
      else updateGrassSync(state);
      for (const key of state.tiles.keys()) {
        if (!state.cachedWantedKeys.has(key)) dropGrassTile(state, key);
      }
      flushDirtySectors(state, asyncMode ? asyncDirtyLimit : Number.POSITIVE_INFINITY);
    },
    tileCount: () => state.tiles.size,
    dispose: () => disposeGrassField(state),
  };
}
