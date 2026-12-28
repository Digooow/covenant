import '@babylonjs/core/Meshes/thinInstanceMesh';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { touchBladeLods, trackBladeLod } from './world-grass-blade-lod.view';
import { attachKitGeometry, disposeKitGeometry } from './world-grass-kit-geometry';
import type { LayerKit } from './world-grass-rings.view';
import {
  type InstanceBatch,
  MATRIX_FLOATS,
  TINT_FLOATS,
  writeInstanceMatrix,
} from './world-grass-scatter.model';

/**
 * Buffers e malhas reaproveitados dos setores de grama (só motor): remontar um setor reescreve o
 * buffer que a malha já tem e um setor que esvazia guarda a malha para o próximo, em vez de
 * alocar arrays de vários MB e buffers novos na GPU a cada passo do herói.
 */
const MIN_SCRATCH = new Vector3();
const MAX_SCRATCH = new Vector3();

function writeBatchBounds(matrices: Float32Array, count: number, topPadM: number): void {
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
  const padXZ = 4;
  MIN_SCRATCH.set(minX - padXZ, minY - 0.5, minZ - padXZ);
  MAX_SCRATCH.set(maxX + padXZ, maxY + topPadM, maxZ + padXZ);
}

export function computeBatchBounds(
  matrices: Float32Array,
  count: number,
  topPadM: number,
): BoundingInfo {
  writeBatchBounds(matrices, count, topPadM);
  return new BoundingInfo(MIN_SCRATCH.clone(), MAX_SCRATCH.clone());
}

/**
 * Folga ao crescer o buffer de um setor: andar troca alguns ladrilhos e o total varia pouco. Quem
 * chama passa também `reserve`, o tamanho do setor cheio: os ladrilhos chegam um a um e, só com
 * a folga, cada setor do horizonte refazia o buffer ~7 vezes (no banco de testes andando, ~230 MB
 * de buffers novos em 10 s, cada um copiado e reenviado à placa).
 */
const SECTOR_BUFFER_HEADROOM = 1.25;

/**
 * Rascunho único onde as matrizes e cores de um setor são montadas antes de ir para a placa.
 * Cada setor guardava a própria cópia na memória (~520 MB no Ultra) só para remontar no lugar;
 * agora o buffer do Babylon aponta para um pedaço deste rascunho, que é reescrito e reenviado
 * logo antes de cada envio. A placa recebe exatamente os mesmos números de antes.
 */
interface SectorScratch {
  matrices: Float32Array;
  tints: Float32Array;
  /** Muda quando o rascunho cresce: um setor com buffer do rascunho antigo refaz o buffer. */
  generation: number;
}

const SCRATCH: SectorScratch = {
  matrices: new Float32Array(0),
  tints: new Float32Array(0),
  generation: 0,
};

function ensureScratch(capacity: number): void {
  if (SCRATCH.matrices.length >= capacity * MATRIX_FLOATS) return;
  const size = Math.max(capacity, (SCRATCH.matrices.length / MATRIX_FLOATS) * 2);
  SCRATCH.matrices = new Float32Array(size * MATRIX_FLOATS);
  SCRATCH.tints = new Float32Array(size * TINT_FLOATS);
  SCRATCH.generation += 1;
}

/** Quantas instâncias o buffer do setor comporta e de qual rascunho ele é. */
interface SectorBuffers {
  readonly capacity: number;
  readonly generation: number;
}

const SECTOR_BUFFERS = new WeakMap<Mesh, SectorBuffers>();

/** Malhas de setores que esvaziaram, prontas para o próximo setor da mesma camada. */
const MAX_POOLED_PER_KIT = 6;
const SECTOR_POOL = new WeakMap<LayerKit, Mesh[]>();

/**
 * Guarda a malha de um setor que esvaziou (com o buffer dela) em vez de descartar: andando, um
 * setor sai por trás e outro entra pela frente, e a malha guardada vira a do novo sem alocar nada.
 */
export function releaseSectorMesh(mesh: Mesh, kit: LayerKit | undefined): void {
  const pool = kit ? (SECTOR_POOL.get(kit) ?? []) : [];
  if (!kit || pool.length >= MAX_POOLED_PER_KIT || mesh.isDisposed()) {
    mesh.dispose();
    return;
  }
  mesh.setEnabled(false);
  pool.push(mesh);
  SECTOR_POOL.set(kit, pool);
}

/** Descarta as malhas guardadas das camadas (ao desmontar o campo de grama). */
export function drainSectorPool(kits: readonly LayerKit[]): void {
  for (const kit of kits) {
    for (const mesh of SECTOR_POOL.get(kit) ?? []) mesh.dispose();
    SECTOR_POOL.delete(kit);
  }
  disposeKitGeometry(kits);
}

export function acquireSectorMesh(scene: Scene, name: string, kit: LayerKit): Mesh {
  const pooled = SECTOR_POOL.get(kit)?.pop();
  if (pooled && !pooled.isDisposed()) {
    pooled.name = name;
    pooled.setEnabled(true);
    return pooled;
  }
  const mesh = new Mesh(name, scene);
  attachKitGeometry(mesh, scene, kit);
  mesh.material = kit.material;
  if (kit.bladeLods) trackBladeLod(mesh, scene, kit.bladeLods);
  return mesh;
}

export function countInstances(batches: readonly InstanceBatch[]): number {
  let total = 0;
  for (const batch of batches) total += Math.max(0, batch.count);
  return total;
}

interface MutableBounds {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

function expandBoundsFromMatrix(bounds: MutableBounds, matrices: Float32Array, at: number): void {
  const x = matrices[at + 12] ?? 0;
  const y = matrices[at + 13] ?? 0;
  const z = matrices[at + 14] ?? 0;
  if (x < bounds.minX) bounds.minX = x;
  if (y < bounds.minY) bounds.minY = y;
  if (z < bounds.minZ) bounds.minZ = z;
  if (x > bounds.maxX) bounds.maxX = x;
  if (y > bounds.maxY) bounds.maxY = y;
  if (z > bounds.maxZ) bounds.maxZ = z;
}

function concatInto(batches: readonly InstanceBatch[], tinted: boolean, topPadM: number): void {
  let mOffset = 0;
  let tOffset = 0;
  const bounds: MutableBounds = {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    minZ: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
    maxZ: Number.NEGATIVE_INFINITY,
  };
  const matrices = SCRATCH.matrices;
  for (const batch of batches) {
    if (batch.count <= 0) continue;
    for (let i = 0; i < batch.count; i += 1) {
      writeInstanceMatrix(batch.transforms, i, matrices, mOffset);
      expandBoundsFromMatrix(bounds, matrices, mOffset);
      mOffset += MATRIX_FLOATS;
    }
    if (tinted && batch.tints.length > 0) {
      SCRATCH.tints.set(batch.tints.subarray(0, batch.count * TINT_FLOATS), tOffset);
    }
    tOffset += batch.count * TINT_FLOATS;
  }
  const padXZ = 4;
  MIN_SCRATCH.set(bounds.minX - padXZ, bounds.minY - 0.5, bounds.minZ - padXZ);
  MAX_SCRATCH.set(bounds.maxX + padXZ, bounds.maxY + topPadM, bounds.maxZ + padXZ);
}

/**
 * Remonta a camada de um setor no próprio buffer da malha quando cabe: só copia e reenvia os
 * dados (`thinInstanceBufferUpdated`). Antes cada remontagem alocava arrays novos de vários MB e
 * um buffer novo na GPU, o que pesava no coletor de lixo e no driver enquanto o herói andava.
 */
export function fillSectorMesh(
  mesh: Mesh,
  kit: LayerKit,
  batches: readonly InstanceBatch[],
  total: number,
  reserve = 0,
): void {
  const current = SECTOR_BUFFERS.get(mesh);
  if (kit.bladeLods) touchBladeLods(mesh.getScene());
  if (
    current !== undefined &&
    current.capacity >= total &&
    current.generation === SCRATCH.generation
  ) {
    // O buffer do setor aponta para o rascunho: escreve nele e reenvia só o que mudou.
    concatInto(batches, kit.tinted, kit.topPadM);
    mesh.thinInstanceCount = total;
    mesh.thinInstanceBufferUpdated('matrix');
    if (kit.tinted) mesh.thinInstanceBufferUpdated('tint');
    mesh.getBoundingInfo().reConstruct(MIN_SCRATCH, MAX_SCRATCH);
    return;
  }
  const capacity = Math.max(
    Math.ceil(total * SECTOR_BUFFER_HEADROOM),
    Math.ceil(reserve),
    current?.capacity ?? 0,
  );
  ensureScratch(capacity);
  SCRATCH.matrices.fill(0, 0, capacity * MATRIX_FLOATS);
  if (kit.tinted) SCRATCH.tints.fill(0, 0, capacity * TINT_FLOATS);
  concatInto(batches, kit.tinted, kit.topPadM);
  SECTOR_BUFFERS.set(mesh, { capacity, generation: SCRATCH.generation });
  mesh.isVisible = true;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = false;
  mesh.cullingStrategy = AbstractMesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
  mesh.doNotSyncBoundingInfo = true;
  mesh.thinInstanceSetBuffer(
    'matrix',
    SCRATCH.matrices.subarray(0, capacity * MATRIX_FLOATS),
    MATRIX_FLOATS,
    false,
  );
  if (kit.tinted) {
    mesh.thinInstanceSetBuffer(
      'tint',
      SCRATCH.tints.subarray(0, capacity * TINT_FLOATS),
      TINT_FLOATS,
      false,
    );
  }
  mesh.thinInstanceCount = total;
  mesh.setBoundingInfo(new BoundingInfo(MIN_SCRATCH.clone(), MAX_SCRATCH.clone()));
  mesh.freezeWorldMatrix();
}
