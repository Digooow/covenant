import '@babylonjs/core/Meshes/thinInstanceMesh';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { FLOWER_SPECIES } from './world-flower-species.model';
import type { GrassRing, LayerKit, LayerName, StoredGrassTile } from './world-grass-rings.view';
import { type InstanceBatch, MATRIX_FLOATS, TINT_FLOATS } from './world-grass-scatter.model';

function computeBatchBounds(matrices: Float32Array, count: number, topPadM: number): BoundingInfo {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < count; i += 1) {
    const base = i * MATRIX_FLOATS;
    const x = matrices[base + 12] ?? 0;
    const y = matrices[base + 13] ?? 0;
    const z = matrices[base + 14] ?? 0;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  const padXZ = 2.6;
  return new BoundingInfo(
    new Vector3(minX - padXZ, minY - 0.5, minZ - padXZ),
    new Vector3(maxX + padXZ, maxY + topPadM, maxZ + padXZ),
  );
}

function updateLayerMesh(mesh: Mesh, kit: LayerKit, batch: InstanceBatch): void {
  mesh.isVisible = true;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = false;
  mesh.cullingStrategy = AbstractMesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
  // Antes do buffer: sem isso o Babylon recalcula a caixa instância por instância (e a jogamos fora).
  mesh.doNotSyncBoundingInfo = true;
  mesh.thinInstanceSetBuffer('matrix', batch.matrices, MATRIX_FLOATS, true);
  if (kit.tinted) mesh.thinInstanceSetBuffer('tint', batch.tints, TINT_FLOATS, true);
  mesh.setBoundingInfo(computeBatchBounds(batch.matrices, batch.count, kit.topPadM));
  mesh.freezeWorldMatrix();
}

function createLayerMesh(scene: Scene, name: string, kit: LayerKit, batch: InstanceBatch): Mesh {
  const mesh = new Mesh(name, scene);
  kit.data.applyToMesh(mesh);
  mesh.material = kit.material;
  updateLayerMesh(mesh, kit, batch);
  return mesh;
}

function concatBatches(batches: readonly InstanceBatch[]): InstanceBatch | null {
  let total = 0;
  let nonEmptyCount = 0;
  let single: InstanceBatch | null = null;
  for (const batch of batches) {
    if (batch.count <= 0) continue;
    total += batch.count;
    nonEmptyCount += 1;
    single = batch;
  }
  if (total === 0) return null;
  if (nonEmptyCount === 1 && single) return single;
  const matrices = new Float32Array(total * MATRIX_FLOATS);
  const tints = new Float32Array(total * TINT_FLOATS);
  let mOffset = 0;
  let tOffset = 0;
  for (const batch of batches) {
    if (batch.count === 0) continue;
    matrices.set(batch.matrices, mOffset);
    mOffset += batch.matrices.length;
    if (batch.tints.length > 0) {
      tints.set(batch.tints, tOffset);
      tOffset += batch.tints.length;
    }
  }
  return { matrices, tints, count: total };
}

function copyFloats(
  dst: Float32Array,
  dstOffset: number,
  src: Float32Array,
  srcOffset: number,
  count: number,
): void {
  for (let k = 0; k < count; k += 1) dst[dstOffset + k] = src[srcOffset + k] ?? 0;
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
      target.matrices,
      cursor * MATRIX_FLOATS,
      batch.matrices,
      i * MATRIX_FLOATS,
      MATRIX_FLOATS,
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
        matrices: new Float32Array(count * MATRIX_FLOATS),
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
): void {
  const merged = concatBatches(layerBatches);
  const prev = existing.get(layer);
  if (!merged) {
    if (prev) {
      prev.dispose();
      existing.delete(layer);
    }
    return;
  }
  if (prev) updateLayerMesh(prev, kit, merged);
  else existing.set(layer, createLayerMesh(scene, `world-${layer}-${sectorKey}`, kit, merged));
}

export function syncSectorMeshes(
  scene: Scene,
  sectorKey: string,
  ring: GrassRing,
  tileList: Iterable<StoredGrassTile>,
  existing: Map<string, Mesh>,
  onlyLayers?: ReadonlySet<LayerName>,
): void {
  const layerBatches: InstanceBatch[] = [];
  for (const layer of Object.keys(ring.kits) as LayerName[]) {
    if (onlyLayers && !onlyLayers.has(layer)) continue;
    const kit = ring.kits[layer];
    if (!kit) continue;
    layerBatches.length = 0;
    for (const entry of tileList) layerBatches.push(entry.scatter[layer]);
    syncLayerMesh(scene, sectorKey, layer, kit, layerBatches, existing);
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
    if (prev) updateLayerMesh(prev, kit, batch);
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
  disposeStaleFlowerMeshes(flowerMeshes, activeKeys, onlyQuadrants);
}

/** Descarta as malhas de flores que sumiram; com `onlyQuadrants`, só dentro desses quadrantes. */
function disposeStaleFlowerMeshes(
  flowerMeshes: Map<string, Mesh>,
  activeKeys: ReadonlySet<string>,
  onlyQuadrants: ReadonlySet<string> | null,
): void {
  for (const [meshKey, prev] of flowerMeshes) {
    if (activeKeys.has(meshKey)) continue;
    if (onlyQuadrants && !onlyQuadrants.has(meshKey.slice(0, meshKey.lastIndexOf(':')))) continue;
    prev.dispose();
    flowerMeshes.delete(meshKey);
  }
}
