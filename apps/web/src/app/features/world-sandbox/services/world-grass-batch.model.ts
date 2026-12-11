import { type WorldMapLayout, sampleSurfaceHeight } from '@covenant/shared';
import {
  type GrassProfile,
  type GroundCover,
  type ScatterGrid,
  coverNoise,
} from './world-ground-cover.model';

export interface InstanceBatch {
  readonly matrices: Float32Array;
  readonly tints: Float32Array;
  readonly count: number;
}

export interface TileKey {
  readonly tx: number;
  readonly tz: number;
}

export interface HeightGrid {
  readonly at: (x: number, z: number) => number;
}

export const MATRIX_FLOATS = 16;
export const TINT_FLOATS = 4;

export class BatchWriter {
  private readonly matrices: number[] = [];
  private readonly tints: number[] = [];

  add(x: number, y: number, z: number, yaw: number, spread: number, lift: number): void {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    this.matrices.push(
      spread * c,
      0,
      -spread * s,
      0,
      0,
      lift,
      0,
      0,
      spread * s,
      0,
      spread * c,
      0,
      x,
      y,
      z,
      1,
    );
  }

  tint(r: number, g: number, b: number, a: number): void {
    this.tints.push(r, g, b, a);
  }

  build(): InstanceBatch {
    return {
      matrices: new Float32Array(this.matrices),
      tints: new Float32Array(this.tints),
      count: this.matrices.length / MATRIX_FLOATS,
    };
  }
}

export function tileHeightGrid(
  layout: WorldMapLayout,
  tile: TileKey,
  grid: ScatterGrid,
): HeightGrid {
  const { tileM, sampleM } = grid;
  const steps = tileM / sampleM;
  const originX = tile.tx * tileM;
  const originZ = tile.tz * tileM;
  const heights: number[] = [];
  for (let iz = 0; iz <= steps; iz += 1) {
    for (let ix = 0; ix <= steps; ix += 1) {
      heights.push(
        sampleSurfaceHeight(layout, { x: originX + ix * sampleM, z: originZ + iz * sampleM }),
      );
    }
  }
  const row = steps + 1;
  const read = (ix: number, iz: number) =>
    heights[Math.min(steps, iz) * row + Math.min(steps, ix)] ?? 0;
  return {
    at: (x, z) => {
      const fx = Math.max(0, Math.min(steps, (x - originX) / sampleM));
      const fz = Math.max(0, Math.min(steps, (z - originZ) / sampleM));
      const ix = Math.floor(fx);
      const iz = Math.floor(fz);
      const u = fx - ix;
      const v = fz - iz;
      const top = read(ix, iz) * (1 - u) + read(ix + 1, iz) * u;
      const bottom = read(ix, iz + 1) * (1 - u) + read(ix + 1, iz + 1) * u;
      return top * (1 - v) + bottom * v;
    },
  };
}

export interface CellContext {
  readonly cx: number;
  readonly cz: number;
  readonly cover: GroundCover;
  readonly grid: HeightGrid;
  readonly profile: GrassProfile;
}

export function jitter(cell: CellContext, index: number, salt: number): readonly [number, number] {
  const size = cell.profile.grid.sampleM;
  return [
    cell.cx + (coverNoise(cell.cx, cell.cz, index * 7 + salt) - 0.5) * size,
    cell.cz + (coverNoise(cell.cx, cell.cz, index * 7 + salt + 1) - 0.5) * size,
  ];
}

export function cellCount(cell: CellContext, perM2: number, share: number): number {
  const area = cell.profile.grid.sampleM ** 2;
  return Math.round(area * perM2 * Math.min(1, Math.max(0, share)));
}
