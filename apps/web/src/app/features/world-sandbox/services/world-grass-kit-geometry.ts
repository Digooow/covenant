import { Buffer, VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { DataBuffer } from '@babylonjs/core/Buffers/dataBuffer';
import { Geometry } from '@babylonjs/core/Meshes/geometry';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { LayerKit } from './world-grass-rings.view';

/**
 * Geometria do tufo de cada camada de grama, uma vez só por camada (só motor). Todas as malhas
 * da camada compartilham os mesmos buffers de posição, normal, UV e índices na GPU (cada setor
 * só tem os próprios buffers de instâncias). `ownerGeometry` mantém `indexBuffer.references >= 1`
 * até `disposeKitGeometry` liberá-lo sem usar API privada do engine.
 */
interface SharedKitGeometry {
  readonly attributes: readonly (readonly [kind: string, buffer: Buffer, size: number])[];
  readonly indexBuffer: DataBuffer | null;
  readonly indexCount: number;
  readonly is32Bits: boolean;
  readonly ownerGeometry: Geometry | null;
  readonly vertices: number;
}

const KIT_GEOMETRY = new WeakMap<LayerKit, SharedKitGeometry>();

function asFloat32(values: ArrayLike<number>): Float32Array {
  return values instanceof Float32Array ? values : Float32Array.from(values);
}

function sharedKitGeometry(scene: Scene, kit: LayerKit): SharedKitGeometry {
  const cached = KIT_GEOMETRY.get(kit);
  if (cached) return cached;
  const engine = scene.getEngine();
  const { positions, normals, uvs, uvs2, indices } = kit.data;
  const vertices = (positions?.length ?? 0) / 3;
  const sources: readonly (readonly [string, ArrayLike<number> | null | undefined, number])[] = [
    [VertexBuffer.PositionKind, positions, 3],
    [VertexBuffer.NormalKind, normals, 3],
    [VertexBuffer.UVKind, uvs, 2],
    [VertexBuffer.UV2Kind, uvs2, 2],
  ];
  const attributes = sources.flatMap(([kind, values, size]) =>
    values ? [[kind, new Buffer(engine, asFloat32(values), false, size), size] as const] : [],
  );
  const indexCount = indices?.length ?? 0;
  const is32Bits =
    indices instanceof Uint32Array || indices instanceof Int32Array || vertices > 65_535;
  let indexBuffer: DataBuffer | null = null;
  let ownerGeometry: Geometry | null = null;
  if (indices && indexCount > 0) {
    indexBuffer = engine.createIndexBuffer(indices);
    ownerGeometry = new Geometry(Geometry.RandomId(), scene);
    ownerGeometry.setIndexBuffer(indexBuffer, vertices, indexCount, is32Bits);
  }
  const shared: SharedKitGeometry = {
    attributes,
    indexBuffer,
    indexCount,
    is32Bits,
    ownerGeometry,
    vertices,
  };
  KIT_GEOMETRY.set(kit, shared);
  return shared;
}

/** Liga a malha à geometria compartilhada do tufo da camada, sem copiar vértices nem índices. */
export function attachKitGeometry(mesh: Mesh, scene: Scene, kit: LayerKit): void {
  const shared = sharedKitGeometry(scene, kit);
  const geometry = new Geometry(Geometry.RandomId(), scene);
  for (const [kind, buffer, size] of shared.attributes) {
    geometry.setVerticesBuffer(buffer.createVertexBuffer(kind, 0, size), shared.vertices);
  }
  if (shared.indexBuffer) {
    shared.indexBuffer.references += 1;
    geometry.setIndexBuffer(
      shared.indexBuffer,
      shared.vertices,
      shared.indexCount,
      shared.is32Bits,
    );
  }
  geometry.applyToMesh(mesh);
}

/** Solta os buffers compartilhados das camadas (ao desmontar o campo de grama). */
export function disposeKitGeometry(kits: Iterable<LayerKit>): void {
  for (const kit of kits) {
    const shared = KIT_GEOMETRY.get(kit);
    if (!shared) continue;
    for (const [, buffer] of shared.attributes) buffer.dispose();
    shared.ownerGeometry?.dispose();
    KIT_GEOMETRY.delete(kit);
  }
}
