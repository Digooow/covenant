import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier, WorldMapLayout } from '@covenant/shared';
import type { GrassRingName } from './world-gen.protocol';
import {
  type GrassRing,
  type LayerName,
  type StoredGrassTile,
  type WantedTile,
  sectorKeyFor,
} from './world-grass-rings.view';
import {
  flowerQuadrantKey,
  syncNearSpeciesFlowers,
  syncSectorMeshes,
} from './world-grass-sectors.view';
import type { TileKey, TileScatter } from './world-grass-scatter.model';
import { releaseSectorMesh } from './world-grass-sector-buffers';

const SECTOR_TILES_BY_RING: Readonly<Record<GrassRingName, number>> = {
  close: 2,
  near: 4,
  far: 4,
  horizon: 4,
};

export interface ReadyGrassTile {
  readonly key: string;
  readonly ring: GrassRing;
  readonly tile: TileKey;
  readonly scatter: TileScatter;
}

/**
 * Outro desenhista da grama (doc 41): leva as camadas do ladrilho que ele sabe desenhar e devolve o
 * que sobra para os setores de sempre.
 */
export interface GrassTileSink {
  readonly useRings: (rings: readonly GrassRing[]) => void;
  readonly take: (key: string, ring: GrassRing, scatter: TileScatter) => TileScatter;
  readonly remove: (key: string) => void;
}

export interface GrassFieldState {
  readonly sink?: GrassTileSink;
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
  dirtyLayers?: Map<string, Set<LayerName>>;
  readonly pending: Map<string, () => void>;
  readonly ready: ReadyGrassTile[];
  readyHead?: number;
  nearFlowersDirty: boolean;
  /** Quadrantes de flores do anel perto que ganharam ou perderam tiles desde a última remontagem. */
  readonly dirtyFlowerQuadrants: Set<string>;
  lastScanX: number;
  lastScanZ: number;
  cachedWanted: {
    readonly ring: GrassRing;
    readonly entries: WantedTile[];
    /** Onde o herói estava quando este anel montou a lista (cada anel recalcula no seu passo). */
    readonly scanX?: number;
    readonly scanZ?: number;
    /** Falso quando a lista é a mesma do quadro anterior: nada novo a pedir aos workers. */
    readonly fresh?: boolean;
  }[];
  cachedWantedKeys: Set<string>;
  /** Onde cada anel estava na última vez que pediu ladrilhos aos workers. */
  enqueuedScans?: Map<GrassRing, { readonly x: number; readonly z: number }>;
}

function addActiveLayers(target: Set<LayerName>, scatter?: TileScatter): void {
  if (!scatter) return;
  for (const layer of Object.keys(scatter) as LayerName[]) {
    if ((scatter[layer]?.count ?? 0) > 0) target.add(layer);
  }
}

function markSectorLayersDirty(
  state: GrassFieldState,
  sectorKey: string,
  primary: TileScatter,
  secondary?: TileScatter,
): void {
  const alreadyQueuedFull = state.dirtySectors.has(sectorKey) && !state.dirtyLayers?.has(sectorKey);
  state.dirtySectors.add(sectorKey);
  if (alreadyQueuedFull) return;
  if (Object.keys(primary).length === 0 && (!secondary || Object.keys(secondary).length === 0)) {
    return;
  }
  const dirtyMap = state.dirtyLayers ?? new Map<string, Set<LayerName>>();
  state.dirtyLayers = dirtyMap;
  const target = dirtyMap.get(sectorKey) ?? new Set<LayerName>();
  dirtyMap.set(sectorKey, target);
  addActiveLayers(target, primary);
  addActiveLayers(target, secondary);
}

export function storeGrassTile(
  state: GrassFieldState,
  ring: GrassRing,
  key: string,
  tile: TileKey,
  built: TileScatter,
): void {
  const scatter = state.sink?.take(key, ring, built) ?? built;
  const prev = state.tiles.get(key);
  if (prev) {
    state.sectorTiles.get(prev.sectorKey)?.delete(prev);
    if (state.nearTiles.delete(prev)) state.dirtyFlowerQuadrants.add(flowerQuadrantKey(prev.tile));
  }
  const sectorKey = sectorKeyFor(ring.name, tile, SECTOR_TILES_BY_RING[ring.name]);
  const entry: StoredGrassTile = { ring, tile, sectorKey, scatter };
  state.tiles.set(key, entry);
  const members = state.sectorTiles.get(sectorKey) ?? new Set<StoredGrassTile>();
  state.sectorTiles.set(sectorKey, members);
  members.add(entry);
  state.sectorRings.set(sectorKey, ring);
  markSectorLayersDirty(
    state,
    sectorKey,
    scatter,
    prev?.sectorKey === sectorKey ? prev.scatter : undefined,
  );
  if (prev && prev.sectorKey !== sectorKey)
    markSectorLayersDirty(state, prev.sectorKey, prev.scatter);
  if (ring.name === 'near') {
    state.nearTiles.add(entry);
    state.nearFlowersDirty = true;
    state.dirtyFlowerQuadrants.add(flowerQuadrantKey(tile));
  }
}

export function dropGrassTile(state: GrassFieldState, key: string): void {
  const existing = state.tiles.get(key);
  if (!existing) return;
  state.sink?.remove(key);
  state.tiles.delete(key);
  const members = state.sectorTiles.get(existing.sectorKey);
  members?.delete(existing);
  if (members?.size === 0) state.sectorTiles.delete(existing.sectorKey);
  markSectorLayersDirty(state, existing.sectorKey, existing.scatter);
  if (existing.ring.name === 'near') {
    state.nearTiles.delete(existing);
    state.nearFlowersDirty = true;
    state.dirtyFlowerQuadrants.add(flowerQuadrantKey(existing.tile));
  }
}

function flushOneSector(state: GrassFieldState, sectorKey: string): void {
  state.dirtySectors.delete(sectorKey);
  const onlyLayers = state.dirtyLayers?.get(sectorKey);
  state.dirtyLayers?.delete(sectorKey);
  const members = state.sectorTiles.get(sectorKey);
  const ring = state.sectorRings.get(sectorKey);
  const existing = state.sectorMeshes.get(sectorKey);
  if (!members || members.size === 0 || !ring) {
    if (existing) {
      for (const [layer, mesh] of existing) {
        releaseSectorMesh(mesh, ring?.kits?.[layer as keyof GrassRing['kits']]);
      }
    }
    state.sectorMeshes.delete(sectorKey);
    state.sectorRings.delete(sectorKey);
    return;
  }
  const map = existing ?? new Map<string, Mesh>();
  state.sectorMeshes.set(sectorKey, map);
  const side = SECTOR_TILES_BY_RING[ring.name];
  syncSectorMeshes(state.scene, sectorKey, ring, members, map, onlyLayers, side * side);
  for (const member of members) member.drawn = true;
}

/**
 * Remonta até `limit` setores sujos. Com `budgetMs`, para assim que o tempo do quadro estoura
 * (sempre faz ao menos um): o resto fica para os próximos quadros em vez de virar um pico.
 */
export function flushDirtySectors(
  state: GrassFieldState,
  limit: number,
  budgetMs = Number.POSITIVE_INFINITY,
): void {
  let flushedSectors = 0;
  const startedAt = Number.isFinite(budgetMs) ? performance.now() : 0;
  const batchKeys: string[] = [];
  for (const key of state.dirtySectors) {
    if (batchKeys.length >= limit) break;
    batchKeys.push(key);
  }
  for (const sectorKey of batchKeys) {
    if (
      flushedSectors > 0 &&
      Number.isFinite(budgetMs) &&
      performance.now() - startedAt >= budgetMs
    ) {
      break;
    }
    flushOneSector(state, sectorKey);
    flushedSectors += 1;
  }
  const near = state.rings[0];
  const flushAll = !Number.isFinite(limit);
  if (state.nearFlowersDirty && near && (flushAll || flushedSectors === 0)) {
    state.nearFlowersDirty = false;
    const quadrants = new Set(state.dirtyFlowerQuadrants);
    state.dirtyFlowerQuadrants.clear();
    syncNearSpeciesFlowers(state.scene, near, state.nearTiles, state.nearFlowerMeshes, quadrants);
  }
}

export function pauseGrassStreaming(state: GrassFieldState): void {
  if (state.pending.size > 0) {
    for (const cancel of state.pending.values()) cancel();
    state.pending.clear();
  }
  state.ready.length = 0;
  state.readyHead = 0;
  state.lastScanX = Number.NaN;
}
