import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { FLOWER_SPECIES } from './world-flower-species.model';
import {
  acquireSectorMesh,
  countInstances,
  fillSectorMesh,
  releaseSectorMesh,
} from './world-grass-sector-buffers';
import type { GrassRing, LayerKit, LayerName, StoredGrassTile } from './world-grass-rings.view';
import { type InstanceBatch, TINT_FLOATS, TRANSFORM_FLOATS } from './world-grass-scatter.model';

function createLayerMesh(scene: Scene, name: string, kit: LayerKit, batch: InstanceBatch): Mesh {
  const mesh = acquireSectorMesh(scene, name, kit);
  fillSectorMesh(mesh, kit, [batch], batch.count);
  return mesh;
}

function copyFloats(
  dst: Float32Array,
  dstOffset: number,
  src: Float32Array,
  srcOffset: number,
  count: number,
): void {
  dst.set(src.subarray(srcOffset, srcOffset + count), dstOffset);
}

function clampSpeciesId(value: number | undefined, maxId: number): number {
  const id = Math.round(value ?? 0);
  if (id < 0) return 0;
  return Math.min(id, maxId);
}

function scatterBatchIntoSpecies(
  batch: InstanceBatch,
  out: Map<number, InstanceBatch>,
  cursors: Int32Array,
  maxId: number,
): void {
  for (let i = 0; i < batch.count; i += 1) {
    const tBase = i * TINT_FLOATS;
    const id = clampSpeciesId(batch.tints[tBase + 3], maxId);
    const target = out.get(id);
    if (!target) continue;
    const cursor = cursors[id] ?? 0;
    cursors[id] = cursor + 1;
    copyFloats(
      target.transforms,
      cursor * TRANSFORM_FLOATS,
      batch.transforms,
      i * TRANSFORM_FLOATS,
      TRANSFORM_FLOATS,
    );
    copyFloats(target.tints, cursor * TINT_FLOATS, batch.tints, tBase, TINT_FLOATS);
  }
}

function splitFlowersBySpecies(batches: readonly InstanceBatch[]): Map<number, InstanceBatch> {
  const speciesCount = FLOWER_SPECIES.length;
  const maxId = speciesCount - 1;
  const counts = new Int32Array(speciesCount);
  for (const batch of batches) {
    for (let i = 0; i < batch.count; i += 1) {
      const id = clampSpeciesId(batch.tints[i * TINT_FLOATS + 3], maxId);
      counts[id] = (counts[id] ?? 0) + 1;
    }
  }
  const out = new Map<number, InstanceBatch>();
  for (let id = 0; id < speciesCount; id += 1) {
    const count = counts[id] ?? 0;
    if (count > 0) {
      out.set(id, {
        transforms: new Float32Array(count * TRANSFORM_FLOATS),
        tints: new Float32Array(count * TINT_FLOATS),
        count,
      });
    }
  }
  if (out.size === 0) return out;
  const cursors = new Int32Array(speciesCount);
  for (const batch of batches) scatterBatchIntoSpecies(batch, out, cursors, maxId);
  return out;
}

function syncLayerMesh(
  scene: Scene,
  sectorKey: string,
  layer: LayerName,
  kit: LayerKit,
  layerBatches: readonly InstanceBatch[],
  existing: Map<string, Mesh>,
  fullTiles: number,
): void {
  const total = countInstances(layerBatches);
  // Reserva para o setor cheio pela média dos ladrilhos que já chegaram (folga de 10%).
  const reserve =
    layerBatches.length > 0 ? (total / layerBatches.length) * Math.max(fullTiles, 1) * 1.1 : 0;
  const prev = existing.get(layer);
  if (total === 0) {
    if (prev) {
      releaseSectorMesh(prev, kit);
      existing.delete(layer);
    }
    return;
  }
  if (prev) {
    fillSectorMesh(prev, kit, layerBatches, total, reserve);
    return;
  }
  const mesh = acquireSectorMesh(scene, `world-${layer}-${sectorKey}`, kit);
  fillSectorMesh(mesh, kit, layerBatches, total, reserve);
  existing.set(layer, mesh);
}

export function syncSectorMeshes(
  scene: Scene,
  sectorKey: string,
  ring: GrassRing,
  tileList: Iterable<StoredGrassTile>,
  existing: Map<string, Mesh>,
  onlyLayers?: ReadonlySet<LayerName>,
  fullTiles = 1,
): void {
  const layerBatches: InstanceBatch[] = [];
  for (const layer of Object.keys(ring.kits) as LayerName[]) {
    if (onlyLayers && !onlyLayers.has(layer)) continue;
    const kit = ring.kits[layer];
    if (!kit) continue;
    layerBatches.length = 0;
    for (const entry of tileList) layerBatches.push(entry.scatter[layer]);
    syncLayerMesh(scene, sectorKey, layer, kit, layerBatches, existing, fullTiles);
  }
}

const FLOWER_QUADRANT_TILES = 6;

/** Quadrante de flores (6×6 tiles do anel perto) de um tile: cada um vira suas próprias malhas. */
export function flowerQuadrantKey(tile: { readonly tx: number; readonly tz: number }): string {
  return `${Math.floor(tile.tx / FLOWER_QUADRANT_TILES)},${Math.floor(tile.tz / FLOWER_QUADRANT_TILES)}`;
}

function groupTilesByFlowerQuadrant(
  nearTiles: Iterable<StoredGrassTile>,
  onlyQuadrants: ReadonlySet<string> | null,
): Map<string, StoredGrassTile[]> {
  const quadrants = new Map<string, StoredGrassTile[]>();
  for (const entry of nearTiles) {
    const key = flowerQuadrantKey(entry.tile);
    if (onlyQuadrants && !onlyQuadrants.has(key)) continue;
    const list = quadrants.get(key);
    if (list) list.push(entry);
    else quadrants.set(key, [entry]);
  }
  return quadrants;
}

function syncFlowerQuadrant(
  scene: Scene,
  quadKey: string,
  tiles: readonly StoredGrassTile[],
  kits: readonly LayerKit[],
  flowerMeshes: Map<string, Mesh>,
  activeKeys: Set<string>,
): void {
  const flowerBatches = tiles.map((entry) => entry.scatter.flowers);
  const bySpecies = splitFlowersBySpecies(flowerBatches);
  for (let speciesId = 0; speciesId < kits.length; speciesId += 1) {
    const kit = kits[speciesId];
    const batch = bySpecies.get(speciesId);
    if (!kit || !batch?.count) continue;
    const meshKey = `${quadKey}:${speciesId}`;
    activeKeys.add(meshKey);
    const prev = flowerMeshes.get(meshKey);
    if (prev) fillSectorMesh(prev, kit, [batch], batch.count);
    else {
      flowerMeshes.set(
        meshKey,
        createLayerMesh(scene, `world-flowers-near-${quadKey}-s${speciesId}`, kit, batch),
      );
    }
  }
}

/**
 * Remonta as flores do anel perto por espécie. Com `onlyQuadrants`, só os quadrantes que mudaram
 * (andar troca um punhado de tiles; refazer todos os quadrantes travava o quadro na thread principal).
 */
export function syncNearSpeciesFlowers(
  scene: Scene,
  near: GrassRing,
  nearTiles: Iterable<StoredGrassTile>,
  flowerMeshes: Map<string, Mesh>,
  onlyQuadrants: ReadonlySet<string> | null = null,
): void {
  const kits = near.speciesFlowerKits;
  if (!kits) return;
  const activeKeys = new Set<string>();
  for (const [quadKey, tiles] of groupTilesByFlowerQuadrant(nearTiles, onlyQuadrants)) {
    syncFlowerQuadrant(scene, quadKey, tiles, kits, flowerMeshes, activeKeys);
  }
  disposeStaleFlowerMeshes(flowerMeshes, activeKeys, onlyQuadrants, kits);
}

/** Descarta (devolve ao pool) as malhas de flores que sumiram; com `onlyQuadrants`, só dentro desses quadrantes. */
function disposeStaleFlowerMeshes(
  flowerMeshes: Map<string, Mesh>,
  activeKeys: ReadonlySet<string>,
  onlyQuadrants: ReadonlySet<string> | null,
  kits: readonly LayerKit[],
): void {
  for (const [meshKey, prev] of flowerMeshes) {
    if (activeKeys.has(meshKey)) continue;
    const colon = meshKey.lastIndexOf(':');
    if (onlyQuadrants && !onlyQuadrants.has(meshKey.slice(0, colon))) continue;
    const speciesId = Number(meshKey.slice(colon + 1));
    releaseSectorMesh(prev, Number.isInteger(speciesId) ? kits[speciesId] : undefined);
    flowerMeshes.delete(meshKey);
  }
}
