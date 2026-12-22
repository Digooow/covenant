import type { GrowableFloat32 } from './world-float-buffer.util';
import type { ChunkKey } from './world-hex-chunk.model';
import data from './world-horizon-forest.data.json';

/** Lote de cartazes em construção: matrizes, célula do atlas e pedaço dono. */
export interface BuildAcc {
  readonly matrices: GrowableFloat32;
  readonly meta: GrowableFloat32;
  readonly chunks: GrowableFloat32;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export const CELL_MAP = new Map(data.species.map((s) => [s.cell, s]));
export const INV_GRID = 1 / data.grid;
export const SPAN = INV_GRID - data.rules.CELL_UV_PAD * 2;

/** Pedaço dono do cartaz: o cartaz some quando a natureza de verdade desse pedaço aparece. */
export function pushOwner(acc: BuildAcc, key: ChunkKey): void {
  acc.chunks.push4(key.cx, key.cz, 0, 0);
}

export function growBounds(
  acc: BuildAcc,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
): void {
  acc.minX = Math.min(acc.minX, x - w);
  acc.maxX = Math.max(acc.maxX, x + w);
  acc.minY = Math.min(acc.minY, y - 1);
  acc.maxY = Math.max(acc.maxY, y + h);
  acc.minZ = Math.min(acc.minZ, z - w);
  acc.maxZ = Math.max(acc.maxZ, z + w);
}
