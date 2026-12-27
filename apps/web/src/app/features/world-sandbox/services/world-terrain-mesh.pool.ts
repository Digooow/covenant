import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { Material } from '@babylonjs/core/Materials/material';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { TERRAIN_SPLAT_ATTRIBUTES } from './world-terrain-layers';
import { applyTerrainSurfaceBounds } from './world-terrain-surface.mesh';
import type { TerrainSurface } from './world-terrain-surface.model';

const SPLAT_STRIDE = 4;
export const MAX_POOLED_TERRAIN_MESHES = 16;

interface PooledTerrainMeta {
  readonly vertexLength: number;
  readonly indexLength: number;
}

export interface TerrainMeshPool {
  readonly acquire: (name: string, surface: TerrainSurface, curvaturePadM?: number) => Mesh;
  readonly release: (mesh: Mesh) => void;
  readonly pooledCount: () => number;
  readonly dispose: () => void;
}

function createPooledTerrainMesh(
  scene: Scene,
  name: string,
  surface: TerrainSurface,
  material: Material,
  curvaturePadM: number,
): Mesh {
  const mesh = new Mesh(name, scene);
  mesh.doNotSyncBoundingInfo = true;
  // Ordem obrigatória para WebGPU: índices antes de posições (submalha nasce com contagem exata).
  mesh.setIndices(surface.indices, null, false, true);
  mesh.setVerticesData(VertexBuffer.PositionKind, surface.positions, true, 3);
  mesh.setVerticesData(VertexBuffer.NormalKind, surface.normals, true, 3);
  for (let group = 0; group < TERRAIN_SPLAT_ATTRIBUTES.length; group += 1) {
    const attribute = TERRAIN_SPLAT_ATTRIBUTES[group];
    const data = surface.splat[group];
    if (attribute && data) mesh.setVerticesData(attribute.name, data, true, SPLAT_STRIDE);
  }
  applyTerrainSurfaceBounds(mesh, surface, curvaturePadM, false);
  mesh.material = material;
  mesh.receiveShadows = true;
  mesh.isPickable = false;
  mesh.cullingStrategy = AbstractMesh.CULLINGSTRATEGY_STANDARD;
  mesh.freezeWorldMatrix();
  // Libera cópias CPU de vértices/índices uma única vez (preserva _totalIndices no Babylon 9).
  mesh.geometry?.clearCachedData();
  return mesh;
}

function updateVertexBufferDirect(mesh: Mesh, kind: string, data: Float32Array): void {
  const vb = mesh.geometry?.getVertexBuffer(kind);
  if (vb) vb.updateDirectly(data, 0);
  else mesh.updateVerticesData(kind, data, false, false);
}

function updatePooledTerrainMesh(
  mesh: Mesh,
  name: string,
  surface: TerrainSurface,
  curvaturePadM: number,
): void {
  mesh.name = name;
  updateVertexBufferDirect(mesh, VertexBuffer.PositionKind, surface.positions);
  updateVertexBufferDirect(mesh, VertexBuffer.NormalKind, surface.normals);
  for (let group = 0; group < TERRAIN_SPLAT_ATTRIBUTES.length; group += 1) {
    const attribute = TERRAIN_SPLAT_ATTRIBUTES[group];
    const data = surface.splat[group];
    if (attribute && data) updateVertexBufferDirect(mesh, attribute.name, data);
  }
  applyTerrainSurfaceBounds(mesh, surface, curvaturePadM, true);
  mesh.receiveShadows = true;
  mesh.isVisible = true;
  mesh.setEnabled(true);
}

/**
 * Pool de malhas de terreno para chunks próximos: recicla VBOs GPU atualizáveis ao voar
 * e evita criar/destruir `Mesh`, `Geometry` e buffers WebGL/WebGPU a cada troca de chunk.
 */
export function createTerrainMeshPool(scene: Scene, material: Material): TerrainMeshPool {
  const pool: Mesh[] = [];
  const meta = new WeakMap<Mesh, PooledTerrainMeta>();

  const popMatching = (vertexLength: number, indexLength: number): Mesh | null => {
    for (let i = pool.length - 1; i >= 0; i -= 1) {
      const candidate = pool[i];
      if (!candidate || candidate.isDisposed()) {
        pool.splice(i, 1);
        continue;
      }
      const info = meta.get(candidate);
      if (info?.vertexLength === vertexLength && info.indexLength === indexLength) {
        pool.splice(i, 1);
        return candidate;
      }
    }
    return null;
  };

  return {
    acquire: (name, surface, curvaturePadM = 0) => {
      const reused = popMatching(surface.positions.length, surface.indices.length);
      if (reused) {
        updatePooledTerrainMesh(reused, name, surface, curvaturePadM);
        return reused;
      }
      const created = createPooledTerrainMesh(scene, name, surface, material, curvaturePadM);
      meta.set(created, {
        vertexLength: surface.positions.length,
        indexLength: surface.indices.length,
      });
      return created;
    },
    release: (mesh) => {
      if (pool.length >= MAX_POOLED_TERRAIN_MESHES || mesh.isDisposed() || !meta.has(mesh)) {
        mesh.dispose();
        return;
      }
      mesh.isVisible = false;
      mesh.setEnabled(false);
      pool.push(mesh);
    },
    pooledCount: () => pool.length,
    dispose: () => {
      for (const mesh of pool) {
        if (!mesh.isDisposed()) mesh.dispose();
      }
      pool.length = 0;
    },
  };
}
