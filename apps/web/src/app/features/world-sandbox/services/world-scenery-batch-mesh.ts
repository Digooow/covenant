import '@babylonjs/core/Meshes/thinInstanceMesh';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Geometry } from '@babylonjs/core/Meshes/geometry';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import { curvatureDropAt } from './world-curvature.model';
import type { ShadowCaster } from './world-scenery.view';

export interface BucketUploadData {
  readonly castsShadow: boolean;
  readonly matrices: Float32Array;
  readonly count?: number;
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
}

const MATRIX_STRIDE = 16;
const BATCH_BUFFER_HEADROOM = 1.25;
const MIN_BATCH_INSTANCES = 4;
const SCENERY_CURVATURE_PAD_M = curvatureDropAt(420);
const VISUAL_LAYER_MASK = 0x0fffffff;
const BATCH_MATRIX_BUFFERS = new WeakMap<Mesh, Float32Array>();
const MIN_SCRATCH = new Vector3();
const MAX_SCRATCH = new Vector3();

/**
 * Geometria própria que reaproveita os buffers da GPU do modelo. Com a mesma `Geometry`,
 * as thin instances de todas as regiões caíam num buffer só: cada região desenhava as
 * árvores da última região montada, e a floresta pulava de lugar e sumia. Os buffers
 * continuam do modelo (sem posse), e o de índices ganha uma referência a mais.
 */
function shareTemplateGeometry(source: Geometry, mesh: Mesh): void {
  const geometry = new Geometry(`${mesh.name}-geometry`, mesh.getScene());
  const totalVertices = source.getTotalVertices();
  for (const [kind, buffer] of Object.entries(source.getVertexBuffers() ?? {})) {
    if (buffer.getIsInstanced()) continue;
    const shared = new VertexBuffer(mesh.getEngine(), buffer.getWrapperBuffer(), kind, {
      stride: buffer.byteStride,
      offset: buffer.byteOffset,
      size: buffer.getSize(),
      type: buffer.type,
      normalized: buffer.normalized,
      useBytes: true,
      takeBufferOwnership: false,
    });
    geometry.setVerticesBuffer(shared, totalVertices);
  }
  const indexBuffer = source.getIndexBuffer();
  if (indexBuffer) {
    indexBuffer.references += 1;
    geometry.setIndexBuffer(
      indexBuffer,
      totalVertices,
      source.getTotalIndices(),
      indexBuffer.is32Bits,
    );
  }
  geometry.applyToMesh(mesh);
}

export function createBatchMesh(template: Mesh, name: string): Mesh | null {
  const geometry = template.geometry;
  if (!geometry) return template.clone(name, null, true);
  const mesh = new Mesh(name, template.getScene());
  mesh.material = template.material;
  mesh.sideOrientation = template.sideOrientation;
  shareTemplateGeometry(geometry, mesh);
  if (template.subMeshes.length > 1 || (template.subMeshes[0]?.materialIndex ?? 0) !== 0) {
    mesh.subMeshes = [];
    for (const sub of template.subMeshes) {
      SubMesh.AddToMesh(
        sub.materialIndex,
        sub.verticesStart,
        sub.verticesCount,
        sub.indexStart,
        sub.indexCount,
        mesh,
      );
    }
  }
  for (const lod of template.getLODLevels()) {
    mesh.addLODLevel(lod.distanceOrScreenCoverage, lod.mesh);
  }
  return mesh;
}

const MAX_RECYCLED_PER_TEMPLATE = 4;
const MAX_POOLED_BUFFER_FLOATS = 256 * MATRIX_STRIDE;

/** Reaproveita malhas de região para evitar alocar buffers GPU a cada troca de chunk. */
export function acquirePooledBatchMesh(
  recycled: Map<Mesh, Mesh[]>,
  template: Mesh,
  name: string,
): Mesh | null {
  const pooled = recycled.get(template)?.pop();
  if (pooled && !pooled.isDisposed()) {
    pooled.setEnabled(true);
    pooled.isVisible = true;
    return pooled;
  }
  return createBatchMesh(template, name);
}

export function recycleBatchMesh(recycled: Map<Mesh, Mesh[]>, template: Mesh, mesh: Mesh): void {
  const pool = recycled.get(template);
  const backing = BATCH_MATRIX_BUFFERS.get(mesh);
  const oversized = backing !== undefined && backing.length > MAX_POOLED_BUFFER_FLOATS;
  if (oversized || (pool?.length ?? 0) >= MAX_RECYCLED_PER_TEMPLATE || template.isDisposed()) {
    BATCH_MATRIX_BUFFERS.delete(mesh);
    mesh.dispose(false, false);
    return;
  }
  mesh.thinInstanceCount = 0;
  mesh.layerMask = VISUAL_LAYER_MASK;
  mesh.isVisible = false;
  mesh.setEnabled(false);
  if (pool) pool.push(mesh);
  else recycled.set(template, [mesh]);
}

export function disposeBatchPool(recycled: Map<Mesh, Mesh[]>): void {
  for (const pool of recycled.values()) {
    for (const mesh of pool) mesh.dispose(false, false);
  }
  recycled.clear();
}

export function applyBucketToBatchMesh(
  mesh: Mesh,
  bucket: BucketUploadData,
  castShadows: boolean,
  cast: ShadowCaster,
): void {
  mesh.isVisible = true;
  mesh.isPickable = false;
  mesh.layerMask = VISUAL_LAYER_MASK;
  mesh.cullingStrategy = AbstractMesh.CULLINGSTRATEGY_STANDARD;
  // Antes do buffer: evita o Babylon varrer todas as instâncias para uma caixa que trocamos logo abaixo.
  mesh.doNotSyncBoundingInfo = true;
  const src = bucket.matrices;
  const count = bucket.count ?? Math.floor(src.length / MATRIX_STRIDE);
  const existing = BATCH_MATRIX_BUFFERS.get(mesh);
  if (existing !== undefined && existing.length >= src.length) {
    existing.set(src, 0);
    mesh.thinInstanceCount = count;
    mesh.thinInstanceBufferUpdated('matrix');
  } else {
    const capacityInstances = Math.max(
      MIN_BATCH_INSTANCES,
      Math.ceil(count * BATCH_BUFFER_HEADROOM),
    );
    const backing = new Float32Array(capacityInstances * MATRIX_STRIDE);
    backing.set(src, 0);
    BATCH_MATRIX_BUFFERS.set(mesh, backing);
    mesh.thinInstanceSetBuffer('matrix', backing, MATRIX_STRIDE, false);
    mesh.thinInstanceCount = count;
  }
  MIN_SCRATCH.set(bucket.minX, bucket.minY - SCENERY_CURVATURE_PAD_M, bucket.minZ);
  MAX_SCRATCH.set(bucket.maxX, bucket.maxY, bucket.maxZ);
  if (existing !== undefined) {
    mesh.getBoundingInfo().reConstruct(MIN_SCRATCH, MAX_SCRATCH);
  } else {
    mesh.setBoundingInfo(new BoundingInfo(MIN_SCRATCH.clone(), MAX_SCRATCH.clone()));
  }
  if (!mesh.isWorldMatrixFrozen) mesh.freezeWorldMatrix();
  if (castShadows && bucket.castsShadow) cast(mesh);
}
