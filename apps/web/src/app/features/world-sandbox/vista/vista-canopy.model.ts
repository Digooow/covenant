import type { FarImpostorBatch } from '../services/world-horizon-forest.model';

const MATRIX_FLOATS = 16;
const VEC4_FLOATS = 4;

export interface CanopyGeometry {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** Vermelho: 0 tronco, 1 copa. Verde: altura de 0 a 1. */
  readonly colors: Float32Array;
  readonly indices: Uint16Array;
}

interface CanopyAcc {
  readonly positions: number[];
  readonly normals: number[];
  readonly colors: number[];
  readonly indices: number[];
}

const CANOPY = {
  CENTER_Y: 0.6,
  RADIUS_XZ: 0.47,
  RADIUS_UP: 0.4,
  /** Parte de baixo achatada: de cima e de lado a copa lê como uma massa só. */
  RADIUS_DOWN: 0.3,
  TRUNK_TOP_Y: 0.5,
  TRUNK_ROOT_Y: -0.05,
  TRUNK_RADIUS: 0.045,
  TRUNK_SIDES: 4,
} as const;

/** Tufos da copa: soma de ondas em volta e na altura, sem ruído, igual em toda máquina. */
function lobeAt(theta: number, phi: number): number {
  return (
    1 +
    0.12 * Math.sin(theta * 3 + 0.7) * Math.sin(phi * 2) +
    0.09 * Math.sin(theta * 5 + phi * 3) +
    0.05 * Math.cos(phi * 6 + theta * 2)
  );
}

function pushCanopy(acc: CanopyAcc, around: number, rows: number): void {
  const base = acc.positions.length / 3;
  for (let row = 0; row <= rows; row += 1) {
    const phi = (row / rows) * Math.PI;
    for (let col = 0; col <= around; col += 1) {
      const theta = (col / around) * Math.PI * 2;
      const lobe = lobeAt(theta, phi);
      const flat = Math.sin(phi) * lobe;
      const rise = Math.cos(phi) * lobe;
      const reach = rise > 0 ? CANOPY.RADIUS_UP : CANOPY.RADIUS_DOWN;
      const y = Math.min(1, CANOPY.CENTER_Y + rise * reach);
      acc.positions.push(
        Math.cos(theta) * flat * CANOPY.RADIUS_XZ,
        y,
        Math.sin(theta) * flat * CANOPY.RADIUS_XZ,
      );
      acc.normals.push(Math.cos(theta) * flat, rise, Math.sin(theta) * flat);
      acc.colors.push(1, y, 0, 1);
    }
  }
  pushGridIndices(acc, base, around, rows);
}

function pushGridIndices(acc: CanopyAcc, base: number, around: number, rows: number): void {
  const stride = around + 1;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < around; col += 1) {
      const a = base + row * stride + col;
      const b = a + stride;
      if (row > 0) acc.indices.push(a, b, a + 1);
      if (row < rows - 1) acc.indices.push(a + 1, b, b + 1);
    }
  }
}

function pushTrunk(acc: CanopyAcc): void {
  const base = acc.positions.length / 3;
  const sides = CANOPY.TRUNK_SIDES;
  for (const y of [CANOPY.TRUNK_TOP_Y, CANOPY.TRUNK_ROOT_Y]) {
    for (let side = 0; side <= sides; side += 1) {
      const theta = (side / sides) * Math.PI * 2;
      const [x, z] = [Math.cos(theta), Math.sin(theta)];
      acc.positions.push(x * CANOPY.TRUNK_RADIUS, y, z * CANOPY.TRUNK_RADIUS);
      acc.normals.push(x, 0, z);
      acc.colors.push(0, Math.max(0, y), 0, 1);
    }
  }
  const stride = sides + 1;
  for (let side = 0; side < sides; side += 1) {
    const a = base + side;
    acc.indices.push(a, a + stride, a + 1, a + 1, a + stride, a + stride + 1);
  }
}

/** Árvore de longe em 3D (tronco + copa em tufos), com base 1 × 1 × 1 para a matriz do cartaz. */
export function buildCanopyGeometry(around: number, rows: number): CanopyGeometry {
  const acc: CanopyAcc = { positions: [], normals: [], colors: [], indices: [] };
  pushTrunk(acc);
  pushCanopy(acc, around, rows);
  return {
    positions: Float32Array.from(acc.positions),
    normals: Float32Array.from(acc.normals),
    colors: Float32Array.from(acc.colors),
    indices: Uint16Array.from(acc.indices),
  };
}

function pickInstances(source: FarImpostorBatch, picks: readonly number[]): FarImpostorBatch {
  const copy = (from: Float32Array, stride: number): Float32Array => {
    const out = new Float32Array(picks.length * stride);
    picks.forEach((index, at) => {
      out.set(from.subarray(index * stride, (index + 1) * stride), at * stride);
    });
    return out;
  };
  return {
    ...source,
    count: picks.length,
    matrices: copy(source.matrices, MATRIX_FLOATS),
    meta: copy(source.meta, VEC4_FLOATS),
    chunks: copy(source.chunks, VEC4_FLOATS),
  };
}

export interface CanopySplit {
  readonly trees: FarImpostorBatch | null;
  /** Capim, arbustos e flores do horizonte: seguem no desenho de sempre. */
  readonly cover: FarImpostorBatch | null;
}

/** Separa as árvores (parte do atlas, `meta.z` positivo) da cobertura do horizonte. */
export function splitCanopyBatch(batch: FarImpostorBatch): CanopySplit {
  const trees: number[] = [];
  const cover: number[] = [];
  for (let index = 0; index < batch.count; index += 1) {
    const isTree = (batch.meta[index * VEC4_FLOATS + 2] ?? 0) > 0;
    (isTree ? trees : cover).push(index);
  }
  return {
    trees: trees.length > 0 ? pickInstances(batch, trees) : null,
    cover: cover.length > 0 ? pickInstances(batch, cover) : null,
  };
}
