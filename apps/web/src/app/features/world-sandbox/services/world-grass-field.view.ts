import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier, WorldMapLayout } from '@covenant/shared';
import type { WorldGenPool } from './world-gen.pool';
import {
  type GrassFieldState,
  dropGrassTile,
  flushDirtySectors,
  storeGrassTile,
} from './world-grass-field.state';
import {
  type GrassRing,
  type WantedTile,
  createGrassRings,
  wantedTiles,
} from './world-grass-rings.view';
import { scatterGrassTile } from './world-grass-scatter.model';

export { tilesAround } from './world-grass-rings.view';

export const GRASS_STREAMING = {
  BUILDS_PER_FRAME: 2,
  ASYNC_APPLIES_PER_FRAME: 8,
  ASYNC_APPLIES_LITE_PER_FRAME: 3,
  DIRTY_SECTORS_PER_FRAME: 4,
  DIRTY_SECTORS_LITE_PER_FRAME: 1,
  /** Teto de tempo por quadro para remontar setores de grama na thread principal. */
  DIRTY_SECTORS_BUDGET_MS: 3,
  PRIME_RADIUS_M: 32,
  CORNER_SHARE: 0.71,
  SECTOR_TILES: 4,
  MIN_MOVE_RECOMPUTE_M: 0.75,
  GRASS_PRIORITY_BASE: 50,
} as const;

export interface GrassField {
  readonly prime?: (x: number, z: number) => void;
  readonly update: (x: number, z: number) => void;
  readonly tileCount: () => number;
  readonly dispose: () => void;
}

/** Devolve true quando recalculou os tiles desejados (o jogador andou o bastante). */
function refreshWanted(state: GrassFieldState, x: number, z: number): boolean {
  if (
    state.cachedWanted.length > 0 &&
    Math.hypot(x - state.lastScanX, z - state.lastScanZ) < GRASS_STREAMING.MIN_MOVE_RECOMPUTE_M
  ) {
    return false;
  }
  state.lastScanX = x;
  state.lastScanZ = z;
  state.cachedWanted = state.rings.map((ring) => ({
    ring,
    entries: wantedTiles(ring, x, z, GRASS_STREAMING.CORNER_SHARE),
  }));
  const wantedKeys = new Set<string>();
  for (const { entries } of state.cachedWanted) {
    for (const entry of entries) wantedKeys.add(entry.key);
  }
  state.cachedWantedKeys = wantedKeys;
  return true;
}

/**
 * Tudo assentado: nada na fila, nada no worker, os tiles carregados são exatamente os desejados
 * e nenhum setor espera remontagem. Nesse estado o update inteiro não faria nada.
 */
export function isGrassSettled(state: GrassFieldState): boolean {
  return (
    (state.readyHead ?? 0) >= state.ready.length &&
    state.pending.size === 0 &&
    state.tiles.size === state.cachedWantedKeys.size &&
    state.dirtySectors.size === 0 &&
    !state.nearFlowersDirty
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
        // Fica em `pending` de propósito: sem grama neste ladrilho até ele sair
        // da janela, em vez de pedir o mesmo ladrilho quebrado a cada quadro.
        (reason) => console.warn(`[WorldGrassField] Ladrilho ${entry.key} sem grama (${reason}).`),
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
  let head = state.readyHead ?? 0;
  while (applied < applyLimit && head < state.ready.length) {
    const next = state.ready[head];
    head += 1;
    if (!next || state.tiles.has(next.key) || !state.cachedWantedKeys.has(next.key)) continue;
    storeGrassTile(state, next.ring, next.key, next.tile, next.scatter);
    applied += 1;
  }
  if (head >= state.ready.length) {
    state.ready.length = 0;
    state.readyHead = 0;
  } else {
    state.readyHead = head;
  }
  enqueueGrassTiles(state, activePool);
  for (const [key, cancel] of state.pending) {
    if (!state.cachedWantedKeys.has(key)) {
      cancel();
      state.pending.delete(key);
    }
  }
}

function buildAndStoreTile(state: GrassFieldState, ring: GrassRing, entry: WantedTile): void {
  const scatter = scatterGrassTile(state.layout, entry.tile, ring.profile);
  storeGrassTile(state, ring, entry.key, entry.tile, scatter);
}

function updateGrassSync(state: GrassFieldState): void {
  let budget: number = GRASS_STREAMING.BUILDS_PER_FRAME;
  for (const { ring, entries } of state.cachedWanted) {
    for (const entry of entries) {
      if (budget === 0) break;
      if (state.tiles.has(entry.key)) continue;
      buildAndStoreTile(state, ring, entry);
      budget -= 1;
    }
  }
}

function disposeGrassField(state: GrassFieldState): void {
  for (const cancel of state.pending.values()) cancel();
  state.pending.clear();
  state.ready.length = 0;
  state.readyHead = 0;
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
  state.dirtyLayers?.clear();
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
      buildAndStoreTile(state, near, entry);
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
    readyHead: 0,
    nearFlowersDirty: false,
    dirtyFlowerQuadrants: new Set(),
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
      const rescanned = refreshWanted(state, x, z);
      if (!rescanned && isGrassSettled(state)) return;
      const asyncMode = Boolean(pool?.isActive());
      if (asyncMode && pool) updateGrassAsync(state, pool);
      else updateGrassSync(state);
      for (const key of state.tiles.keys()) {
        if (!state.cachedWantedKeys.has(key)) dropGrassTile(state, key);
      }
      flushDirtySectors(
        state,
        asyncMode ? asyncDirtyLimit : Number.POSITIVE_INFINITY,
        asyncMode ? GRASS_STREAMING.DIRTY_SECTORS_BUDGET_MS : Number.POSITIVE_INFINITY,
      );
    },
    tileCount: () => state.tiles.size,
    dispose: () => disposeGrassField(state),
  };
}
