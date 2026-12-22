import type { Vec3 } from './world-tree-vec.util';

/** Malha crua da árvore procedural, pronta para virar `VertexData` (doc 36). */
export interface TreeGeometry {
  readonly positions: number[];
  readonly normals: number[];
  readonly uvs: number[];
  readonly colors: number[];
  readonly indices: number[];
}

export function emptyGeometry(): TreeGeometry {
  return { positions: [], normals: [], uvs: [], colors: [], indices: [] };
}

export const triangleCount = (geometry: TreeGeometry): number => geometry.indices.length / 3;

export function pushVertex(
  geo: TreeGeometry,
  [p, n]: readonly [Vec3, Vec3],
  uv: readonly [number, number],
  color: readonly [number, number, number],
): void {
  geo.positions.push(p[0], p[1], p[2]);
  geo.normals.push(n[0], n[1], n[2]);
  geo.uvs.push(uv[0], uv[1]);
  geo.colors.push(color[0], color[1], color[2], 1);
}

/** Junta duas malhas numa só (folhas e flores usam a mesma textura e o mesmo material). */
export function mergeGeometry(a: TreeGeometry, b: TreeGeometry): TreeGeometry {
  const offset = a.positions.length / 3;
  return {
    positions: [...a.positions, ...b.positions],
    normals: [...a.normals, ...b.normals],
    uvs: [...a.uvs, ...b.uvs],
    colors: [...a.colors, ...b.colors],
    indices: [...a.indices, ...b.indices.map((index) => index + offset)],
  };
}

/**
 * Escala as malhas juntas para a árvore inteira (folhas do topo incluídas) ter `heightM`,
 * a mesma altura que o cartaz do horizonte e a colisão usam. `reference` mede o topo (a versão
 * de perto), para todas as versões saírem do mesmo tamanho.
 */
export function fitGeometryHeight(
  geometries: readonly TreeGeometry[],
  heightM: number,
  reference: readonly TreeGeometry[] = geometries,
): void {
  const tops = reference.flatMap((geo) => geo.positions.filter((_, i) => i % 3 === 1));
  const top = Math.max(...tops, Number.EPSILON);
  const k = heightM / top;
  for (const geo of geometries) {
    for (let i = 0; i < geo.positions.length; i += 1)
      geo.positions[i] = (geo.positions[i] ?? 0) * k;
  }
}
