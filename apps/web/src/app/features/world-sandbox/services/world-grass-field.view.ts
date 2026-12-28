import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier, WorldMapLayout } from '@covenant/shared';
import type { WorldFollowMotion } from './world-chunk-streamer.model';
import type { WorldGenPool } from './world-gen.pool';
import {
  type GrassFieldState,
  type GrassTileSink,
  dropGrassTile,
  flushDirtySectors,
  pauseGrassStreaming,
  storeGrassTile,
} from './world-grass-field.state';
import {
  type GrassRing,
  type WantedTile,
  createGrassRings,
  isWantedTile,
  wantedTiles,
} from './world-grass-rings.view';
import { drainSectorPool } from './world-grass-sector-buffers';
import { scatterGrassTile } from './world-grass-scatter.model';
import { grassReadinessInView } from './world-grass-view';
import type { WorldViewWedge } from './world-view-wedge.model';

import { grassWarmTargets } from './world-grass-warmup';
import type { ShaderWarmTarget } from './world-shader-warmup';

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
  FAST_FLIGHT_SPEED_MPS: 42,
  HIGH_ALTITUDE_M: 160,
} as const;

export interface GrassField {
  readonly prime?: (x: number, z: number) => void;
  readonly update: (x: number, z: number, motion?: WorldFollowMotion) => void;
  readonly tileCount: () => number;
  /** Tiles de grama queridos já na tela; `done === total` só com tudo assentado. Com `view`, só os visíveis. */
  readonly readiness?: (view?: WorldViewWedge) => { readonly done: number; readonly total: number };
  /** Uma malha escondida por tipo de grama e flor, para compilar os efeitos na entrada. */
  readonly warmTargets?: () => ShaderWarmTarget[];
  readonly dispose: () => void;
}

/** Quanto o herói anda antes de um anel recalcular a lista: um quarto do ladrilho dele. */
const RESCAN_TILE_SHARE = 0.25;

function ringRescanM(ring: GrassRing): number {
  return Math.max(
    GRASS_STREAMING.MIN_MOVE_RECOMPUTE_M,
    ring.profile.grid.tileM * RESCAN_TILE_SHARE,
  );
}

/**
 * Devolve true quando algum anel recalculou os tiles desejados. Cada anel só refaz a lista
 * quando o herói anda um quarto do ladrilho dele: os anéis de longe (até 1,2 km, centenas de
 * ladrilhos) não são varridos e ordenados de novo a cada 0,75 m.
 */
function refreshWanted(state: GrassFieldState, x: number, z: number): boolean {
  if (
    state.cachedWanted.length > 0 &&
    Math.hypot(x - state.lastScanX, z - state.lastScanZ) < GRASS_STREAMING.MIN_MOVE_RECOMPUTE_M
  ) {
    return false;
  }
  state.lastScanX = x;
  state.lastScanZ = z;
  let changed = false;
  state.cachedWanted = state.rings.map((ring, index) => {
    const cached = state.cachedWanted[index];
    if (
      cached?.ring === ring &&
      Math.hypot(x - (cached.scanX ?? Number.NaN), z - (cached.scanZ ?? Number.NaN)) <
        ringRescanM(ring)
    ) {
      return cached.fresh === false ? cached : { ...cached, fresh: false };
    }
    changed = true;
    return {
      ring,
      entries: wantedTiles(ring, x, z, GRASS_STREAMING.CORNER_SHARE),
      scanX: x,
      scanZ: z,
      fresh: true,
    };
  });
  if (!changed) return false;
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
function isGrassSettled(state: GrassFieldState): boolean {
  return (
    (state.readyHead ?? 0) >= state.ready.length &&
    state.pending.size === 0 &&
    state.tiles.size === state.cachedWantedKeys.size &&
    state.dirtySectors.size === 0 &&
    !state.nearFlowersDirty
  );
}

function grassReadiness(state: GrassFieldState): { done: number; total: number } {
  const total = state.cachedWantedKeys.size;
  if (isGrassSettled(state)) return { done: total, total };
  let shown = 0;
  for (const key of state.cachedWantedKeys) if (state.tiles.has(key)) shown += 1;
  return { done: Math.min(shown, Math.max(0, total - 1)), total: Math.max(total, 1) };
}

/**
 * Pede aos workers os ladrilhos que faltam só nos anéis que remontaram a lista neste quadro: voando
 * rápido, os anéis de ladrilho pequeno remontam quase todo quadro, e antes os milhares de
 * ladrilhos dos anéis parados também eram conferidos um a um (~22% do quadro no x32).
 */
function enqueueGrassTiles(state: GrassFieldState, activePool: WorldGenPool): void {
  const scans = (state.enqueuedScans ??= new Map());
  for (const { ring, entries, fresh, scanX, scanZ } of state.cachedWanted) {
    if (fresh === false) continue;
    const before = scans.get(ring);
    if (scanX !== undefined && scanZ !== undefined) scans.set(ring, { x: scanX, z: scanZ });
    for (const entry of entries) {
      if (
        before &&
        isWantedTile(ring, entry.tile, before.x, before.z, GRASS_STREAMING.CORNER_SHARE)
      ) {
        continue;
      }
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

/**
 * Aplica os ladrilhos que voltaram do worker. Pedir ladrilhos novos e cancelar os que saíram da
 * janela só muda quando a lista desejada muda (`rescanned`): antes, milhares de ladrilhos eram
 * conferidos um a um em todo quadro.
 */
function updateGrassAsync(
  state: GrassFieldState,
  activePool: WorldGenPool,
  rescanned: boolean,
): void {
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
  if (!rescanned) return;
  enqueueGrassTiles(state, activePool);
  for (const [key, cancel] of state.pending) {
    if (!state.cachedWantedKeys.has(key)) {
      cancel();
      state.pending.delete(key);
    }
  }
}

function dropUnwantedTiles(state: GrassFieldState): void {
  for (const key of state.tiles.keys()) {
    if (!state.cachedWantedKeys.has(key)) dropGrassTile(state, key);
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
  drainSectorPool(
    state.rings.flatMap((ring) => [...Object.values(ring.kits), ...(ring.speciesFlowerKits ?? [])]),
  );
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
  if (pool?.isActive()) updateGrassAsync(state, pool, true);
}

const shouldPauseGrass = (motion?: WorldFollowMotion): boolean =>
  motion?.flying === true &&
  ((motion.speedMps ?? 0) >= GRASS_STREAMING.FAST_FLIGHT_SPEED_MPS ||
    (motion.altitudeAboveGroundM ?? 0) >= GRASS_STREAMING.HIGH_ALTITUDE_M);

export function createGrassField(
  scene: Scene,
  layout: WorldMapLayout,
  tier: HardwareTier,
  pool?: WorldGenPool,
  sink?: GrassTileSink,
): GrassField {
  const rings = createGrassRings(scene, tier);
  sink?.useRings(rings);
  const state: GrassFieldState = {
    sink,
    scene,
    layout,
    tier,
    rings,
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
    warmTargets: () => grassWarmTargets(scene, state.rings),
    update: (x, z, motion) => {
      if (shouldPauseGrass(motion)) {
        pauseGrassStreaming(state);
        return;
      }
      const rescanned = refreshWanted(state, x, z);
      if (!rescanned && isGrassSettled(state)) return;
      const asyncMode = Boolean(pool?.isActive());
      if (asyncMode && pool) updateGrassAsync(state, pool, rescanned);
      else updateGrassSync(state);
      if (rescanned) dropUnwantedTiles(state);
      flushDirtySectors(
        state,
        asyncMode ? asyncDirtyLimit : Number.POSITIVE_INFINITY,
        asyncMode ? GRASS_STREAMING.DIRTY_SECTORS_BUDGET_MS : Number.POSITIVE_INFINITY,
      );
    },
    tileCount: () => state.tiles.size,
    readiness: (view) => (view ? grassReadinessInView(state, view) : grassReadiness(state)),
    dispose: () => disposeGrassField(state),
  };
}
