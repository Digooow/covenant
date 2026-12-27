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
const MIN_SCRATCH = new Vector3();
const MAX_SCRATCH = new Vector3();

export function applyTerrainSurfaceBounds(
  mesh: Mesh,
  surface: TerrainSurface,
  curvaturePadM = 0,
  reuseExisting = false,
): void {
  if (!surface.bounds) {
    mesh.refreshBoundingInfo();
    return;
  }
  const { min, max } = surface.bounds;
  MIN_SCRATCH.set(min[0], min[1] - curvaturePadM, min[2]);
  MAX_SCRATCH.set(max[0], max[1], max[2]);
  if (reuseExisting) {
    mesh.getBoundingInfo().reConstruct(MIN_SCRATCH, MAX_SCRATCH);
    return;
  }
  mesh.setBoundingInfo(new BoundingInfo(MIN_SCRATCH.clone(), MAX_SCRATCH.clone()));
}

/** Monta a malha estática de um pedaço de terreno (perto ou longe) a partir da superfície gerada. */
export function createTerrainMesh(
  scene: Scene,
  name: string,
  surface: TerrainSurface,
  material: Material,
  curvaturePadM = 0,
): Mesh {
  const mesh = new Mesh(name, scene);
  mesh.doNotSyncBoundingInfo = true;
  // Índices e posições antes dos outros buffers: no WebGPU o Babylon percorre as submalhas a cada
  // buffer novo, e elas só existem depois das posições. Os índices vêm antes das posições para a
  // submalha nascer com a contagem certa de índices; com a ordem inversa ela ficava com a contagem
  // de vértices e o chão desenhava só parte dos triângulos (furos em favo mostrando a água).
  mesh.setIndices(surface.indices, null, false, true);
  mesh.setVerticesData(VertexBuffer.PositionKind, surface.positions, false, 3);
  mesh.setVerticesData(VertexBuffer.NormalKind, surface.normals, false, 3);
  for (let group = 0; group < TERRAIN_SPLAT_ATTRIBUTES.length; group += 1) {
    const attribute = TERRAIN_SPLAT_ATTRIBUTES[group];
    const data = surface.splat[group];
    if (attribute && data) mesh.setVerticesData(attribute.name, data, false, SPLAT_STRIDE);
  }
  applyTerrainSurfaceBounds(mesh, surface, curvaturePadM, false);
  mesh.material = material;
  mesh.receiveShadows = false;
  mesh.isPickable = false;
  mesh.cullingStrategy = AbstractMesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
  mesh.freezeWorldMatrix();
  // A placa de vídeo já recebeu tudo e ninguém lê os vértices do chão de volta (física usa o
  // campo de alturas, perda de contexto remonta a cena): solta a cópia na memória do navegador.
  mesh.geometry?.clearCachedData();
  return mesh;
}
