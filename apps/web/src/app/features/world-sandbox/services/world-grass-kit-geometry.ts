import { Buffer, VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Geometry } from '@babylonjs/core/Meshes/geometry';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { IndicesArray } from '@babylonjs/core/types';
import type { Scene } from '@babylonjs/core/scene';
import type { LayerKit } from './world-grass-rings.view';

/**
 * Geometria do tufo de cada camada de grama, uma vez só por camada (só motor). Antes cada malha
 * de setor copiava o tufo inteiro (`VertexData.applyToMesh`): centenas de malhas iguais somavam
 * ~400 MB de cópias na memória do navegador e outro tanto na placa de vídeo. Agora todas as malhas
 * da camada leem os mesmos buffers de posição, normal e UV; cada uma só tem os próprios buffers de
 * instâncias e de índices.
 */
interface SharedKitGeometry {
  readonly attributes: readonly (readonly [kind: string, buffer: Buffer, size: number])[];
  readonly indices: IndicesArray;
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
  const sources: readonly (readonly [string, ArrayLike<number> | null | undefined, number])[] = [
    [VertexBuffer.PositionKind, positions, 3],
    [VertexBuffer.NormalKind, normals, 3],
    [VertexBuffer.UVKind, uvs, 2],
    [VertexBuffer.UV2Kind, uvs2, 2],
  ];
  const attributes = sources.flatMap(([kind, values, size]) =>
    values ? [[kind, new Buffer(engine, asFloat32(values), false, size), size] as const] : [],
  );
  const shared: SharedKitGeometry = {
    attributes,
    indices: indices ?? [],
    vertices: (positions?.length ?? 0) / 3,
  };
  KIT_GEOMETRY.set(kit, shared);
  return shared;
}

/** Liga a malha à geometria compartilhada do tufo da camada, sem copiar os vértices. */
export function attachKitGeometry(mesh: Mesh, scene: Scene, kit: LayerKit): void {
  const shared = sharedKitGeometry(scene, kit);
  const geometry = new Geometry(Geometry.RandomId(), scene);
  for (const [kind, buffer, size] of shared.attributes) {
    geometry.setVerticesBuffer(buffer.createVertexBuffer(kind, 0, size), shared.vertices);
  }
  geometry.setIndices(shared.indices, shared.vertices);
  geometry.applyToMesh(mesh);
}

/** Solta os buffers compartilhados das camadas (ao desmontar o campo de grama). */
export function disposeKitGeometry(kits: Iterable<LayerKit>): void {
  for (const kit of kits) {
    for (const [, buffer] of KIT_GEOMETRY.get(kit)?.attributes ?? []) buffer.dispose();
    KIT_GEOMETRY.delete(kit);
  }
}
