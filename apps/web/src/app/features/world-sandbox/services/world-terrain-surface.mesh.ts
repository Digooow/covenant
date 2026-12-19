import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import type { Material } from '@babylonjs/core/Materials/material';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { TERRAIN_SPLAT_ATTRIBUTES } from './world-terrain-layers';
import type { TerrainSurface } from './world-terrain-surface.model';

const SPLAT_STRIDE = 4;

/** Monta a malha estática de um pedaço de terreno (perto ou longe) a partir da superfície gerada. */
export function createTerrainMesh(
  scene: Scene,
  name: string,
  surface: TerrainSurface,
  material: Material,
): Mesh {
  const mesh = new Mesh(name, scene);
  mesh.doNotSyncBoundingInfo = true;
  mesh.setVerticesData(VertexBuffer.NormalKind, surface.normals, false, 3);
  for (let group = 0; group < TERRAIN_SPLAT_ATTRIBUTES.length; group += 1) {
    const attribute = TERRAIN_SPLAT_ATTRIBUTES[group];
    const data = surface.splat[group];
    if (attribute && data) mesh.setVerticesData(attribute.name, data, false, SPLAT_STRIDE);
  }
  mesh.setIndices(surface.indices, null, false, true);
  if (surface.bounds && mesh.geometry) {
    const { min, max } = surface.bounds;
    mesh.geometry.useBoundingInfoFromGeometry = true;
    (mesh.geometry as unknown as { _boundingInfo: BoundingInfo })._boundingInfo = new BoundingInfo(
      new Vector3(min[0], min[1], min[2]),
      new Vector3(max[0], max[1], max[2]),
    );
  }
  mesh.setVerticesData(VertexBuffer.PositionKind, surface.positions, false, 3);
  if (!surface.bounds) mesh.refreshBoundingInfo();
  mesh.material = material;
  mesh.receiveShadows = false;
  mesh.isPickable = false;
  mesh.cullingStrategy = AbstractMesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
  mesh.freezeWorldMatrix();
  return mesh;
}
