import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { CreateIcoSphereVertexData } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';

/**
 * Os arbustos paravam no `-lite` (660 a 1.240 triângulos) mesmo com poucos pixels na tela: na mata,
 * eram 5 dos 7 milhões de triângulos das plantas. A casca tem 320 ou 80, sempre em 3D.
 */
const SHELL_DETAILS = [4, 2] as const;
/** A casca passa por fora das folhas; encolhida, cobre a mesma área que elas. */
const SHRINK = 0.94;

const SHELLS = new WeakSet<Mesh>();

export const isBushShell = (mesh: Mesh): boolean => SHELLS.has(mesh);

interface Leaves {
  readonly positions: ArrayLike<number>;
  readonly vertices: readonly number[];
  readonly center: readonly number[];
  readonly half: readonly number[];
}

function leavesOf(mesh: Mesh, part: SubMesh): Leaves | null {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  const indices = mesh.getIndices();
  if (!positions || !indices) return null;
  const used = new Set<number>();
  for (let i = 0; i < part.indexCount; i += 1) used.add(indices[part.indexStart + i] ?? 0);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const vertex of used) {
    for (let axis = 0; axis < 3; axis += 1) {
      const value = positions[vertex * 3 + axis] ?? 0;
      min[axis] = Math.min(min[axis] ?? value, value);
      max[axis] = Math.max(max[axis] ?? value, value);
    }
  }
  return {
    positions,
    vertices: [...used],
    center: min.map((low, axis) => (low + (max[axis] ?? low)) / 2),
    half: min.map((low, axis) => Math.max(0.01, ((max[axis] ?? low) - low) / 2)),
  };
}

/** O vértice do arbusto que mais avança numa direção. */
function outermost(leaves: Leaves, direction: readonly number[]): number {
  let best = 0;
  let reach = -Infinity;
  for (const vertex of leaves.vertices) {
    let along = 0;
    for (let axis = 0; axis < 3; axis += 1) {
      const local = (leaves.positions[vertex * 3 + axis] ?? 0) - (leaves.center[axis] ?? 0);
      along += (local / (leaves.half[axis] ?? 1)) * (direction[axis] ?? 0);
    }
    if (along > reach) [best, reach] = [vertex, along];
  }
  return best;
}

interface ShellCorner {
  readonly direction: readonly number[];
  readonly vertex: number;
}

/** Cantos das faces de uma esfera, cada um preso ao vértice do arbusto na mesma direção. */
function cornersOf(leaves: Leaves, detail: number): ShellCorner[] {
  const sphere = CreateIcoSphereVertexData({ radius: 1, subdivisions: detail, flat: false });
  const at = sphere.positions ?? [];
  const known = new Map<number, ShellCorner>();
  return Array.from(sphere.indices ?? [], (index) => {
    const direction = Array.from(at.slice(index * 3, index * 3 + 3));
    const corner = known.get(index) ?? { direction, vertex: outermost(leaves, direction) };
    known.set(index, corner);
    return corner;
  });
}

/** Cada face tem a cor de uma folha de verdade: a casca fica salpicada como a copa. */
function perFace(corners: readonly ShellCorner[], values: ArrayLike<number>, size: number) {
  return corners.flatMap((_, index) => {
    const vertex = corners[index - (index % 3)]?.vertex ?? 0;
    return Array.from({ length: size }, (__, part) => values[vertex * size + part] ?? 1);
  });
}

function shellData(mesh: Mesh, leaves: Leaves, detail: number): VertexData {
  const corners = cornersOf(leaves, detail);
  const data = new VertexData();
  data.positions = corners.flatMap(({ vertex }) =>
    leaves.center.map(
      (middle, axis) =>
        middle + ((leaves.positions[vertex * 3 + axis] ?? middle) - middle) * SHRINK,
    ),
  );
  data.normals = corners.flatMap(({ direction }) => direction);
  data.indices = corners.map((_, index) => index);
  const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
  if (uvs) data.uvs = perFace(corners, uvs, 2);
  const colors = mesh.getVerticesData(VertexBuffer.ColorKind);
  if (colors) data.colors = perFace(corners, colors, 4);
  return data;
}

/** Versões de longe de um arbusto, feitas das folhas dele, com o mesmo material. */
export function bushShells(bush: Mesh): Mesh[] {
  const [part] = [...bush.subMeshes].sort((a, b) => b.indexCount - a.indexCount);
  const leaves = part && leavesOf(bush, part);
  if (!leaves) return [];
  return SHELL_DETAILS.map((detail) => {
    const shell = new Mesh(`${bush.name}-casca-${detail}`, bush.getScene());
    shellData(bush, leaves, detail).applyToMesh(shell);
    shell.material = part.getMaterial();
    shell.isVisible = false;
    shell.isPickable = false;
    shell.setEnabled(false);
    SHELLS.add(shell);
    return shell;
  });
}
