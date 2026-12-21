import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Geometry } from '@babylonjs/core/Meshes/geometry';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { SubMesh } from '@babylonjs/core/Meshes/subMesh';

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
