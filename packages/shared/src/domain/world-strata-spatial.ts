import type { SolidCircleObstacle } from './world-collision-rules';
import type { PlanarPoint } from './world-hex-grid';
import type { CanopyShadeSource, ChunkShadeGrid } from './world-poisson-tile';

const TRUNK_CELL_SIZE_M = 8;
const KEY_BIAS = 32_768;
const KEY_STRIDE = 65_536;

function bucketKey(cx: number, cz: number): number {
  return (cx + KEY_BIAS) * KEY_STRIDE + (cz + KEY_BIAS);
}

/**
 * Índice espacial 2D para exclusão de troncos em O(1) amortizado (substitui
 * varredura linear O(N²) por pedaço durante a geração de estratos).
 */
export class TrunkSpatialIndex {
  private readonly buckets = new Map<number, SolidCircleObstacle[]>();

  add(obstacle: SolidCircleObstacle): void {
    const key = bucketKey(
      Math.floor(obstacle.x / TRUNK_CELL_SIZE_M),
      Math.floor(obstacle.z / TRUNK_CELL_SIZE_M),
    );
    const list = this.buckets.get(key);
    if (list) {
      list.push(obstacle);
      return;
    }
    this.buckets.set(key, [obstacle]);
  }

  isExcluded(point: PlanarPoint, extraRadiusM: number): boolean {
    const baseCx = Math.floor(point.x / TRUNK_CELL_SIZE_M);
    const baseCz = Math.floor(point.z / TRUNK_CELL_SIZE_M);
    for (let dz = -1; dz <= 1; dz += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const list = this.buckets.get(bucketKey(baseCx + dx, baseCz + dz));
        if (!list) continue;
        if (hitsAnyObstacle(point, list, extraRadiusM)) return true;
      }
    }
    return false;
  }
}

function hitsAnyObstacle(
  point: PlanarPoint,
  list: readonly SolidCircleObstacle[],
  extraRadiusM: number,
): boolean {
  for (const obs of list) {
    const limit = Math.max(0, obs.radiusM) + extraRadiusM;
    const ox = point.x - obs.x;
    const oz = point.z - obs.z;
    if (ox * ox + oz * oz < limit * limit) return true;
  }
  return false;
}

const clampIndex = (pos: number, origin: number, cellM: number, max: number): number =>
  Math.max(0, Math.min(max, Math.floor((pos - origin) / cellM)));

function stampSingleCanopy(grid: ChunkShadeGrid, canopy: CanopyShadeSource): void {
  const r = canopy.canopyRadiusM;
  if (r <= 0 || canopy.shadeStrength <= 0) return;
  const rSq = r * r;
  const c0 = clampIndex(canopy.x - r, grid.originX, grid.cellM, grid.cols - 1);
  const c1 = clampIndex(canopy.x + r, grid.originX, grid.cellM, grid.cols - 1);
  const r0 = clampIndex(canopy.z - r, grid.originZ, grid.cellM, grid.rows - 1);
  const r1 = clampIndex(canopy.z + r, grid.originZ, grid.cellM, grid.rows - 1);
  const shade = grid.shade;
  for (let row = r0; row <= r1; row += 1) {
    const gz = grid.originZ + (row + 0.5) * grid.cellM - canopy.z;
    const offset = row * grid.cols;
    for (let col = c0; col <= c1; col += 1) {
      const gx = grid.originX + (col + 0.5) * grid.cellM - canopy.x;
      if (gx * gx + gz * gz > rSq) continue;
      const idx = offset + col;
      shade[idx] = Math.min(1, (shade[idx] ?? 0) + canopy.shadeStrength);
    }
  }
}

/**
 * Carimba incrementalmente apenas as copas recém-aceitas da camada atual na
 * grade de sombra existente (evita reconstruir a grade inteira 4 vezes).
 */
export function stampCanopiesIntoShadeGrid(
  grid: ChunkShadeGrid,
  canopies: readonly CanopyShadeSource[],
): void {
  for (const canopy of canopies) stampSingleCanopy(grid, canopy);
}
