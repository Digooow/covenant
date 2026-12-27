import {
  type BiomeWeights,
  type WorldMapLayout,
  hexColumnSpacing,
  hexRowSpacing,
  sampleBiomeWeights,
  sampleSurfaceHeight,
} from '@covenant/shared';
import type { ChunkKey } from './world-hex-chunk.model';
import { TERRAIN_SPLAT_ATTRIBUTES } from './world-terrain-layers';
import {
  type ChunkHeightField,
  type SampledTerrainGridSpec,
  TERRAIN_GRID,
  type TerrainSurface,
  type TerrainSurfaceBounds,
  chunkOrigin,
  writeSplatWeightsAt,
} from './world-terrain-surface.model';

export interface SampledTerrainVertices {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly splat: readonly Float32Array[];
  readonly heights: Float32Array;
  readonly bounds: TerrainSurfaceBounds;
}

export interface SampledGridMasks {
  readonly activeVerts: Uint8Array | null;
  readonly neededPad: Uint8Array | null;
  readonly skipCoveredHeights?: boolean;
}

function samplePaddedCell(
  ctx: {
    readonly layout: WorldMapLayout;
    readonly padded: Float32Array;
    readonly biomes: (BiomeWeights | undefined)[];
    readonly activeVerts: Uint8Array | null;
    readonly interiorSpan: number;
    readonly point: { x: number; z: number };
  },
  padIdx: number,
  interiorIdx: number,
): void {
  const needsBiome = interiorIdx >= 0 && (!ctx.activeVerts || ctx.activeVerts[interiorIdx] === 1);
  if (!needsBiome) {
    ctx.padded[padIdx] = sampleSurfaceHeight(ctx.layout, ctx.point);
    return;
  }
  const b = sampleBiomeWeights(ctx.layout, ctx.point);
  ctx.biomes[interiorIdx] = b;
  ctx.padded[padIdx] = sampleSurfaceHeight(ctx.layout, ctx.point, b);
}

export function samplePaddedHeights(
  layout: WorldMapLayout,
  spec: SampledTerrainGridSpec,
  masks?: SampledGridMasks,
): { readonly padded: Float32Array; readonly biomes: readonly (BiomeWeights | undefined)[] } {
  const { originX, originZ, cellsX, cellsZ, stepX, stepZ } = spec;
  const padSpan = cellsX + 3;
  const padded = new Float32Array(padSpan * (cellsZ + 3));
  const interiorSpan = cellsX + 1;
  const biomes = Array.from<BiomeWeights | undefined>({ length: interiorSpan * (cellsZ + 1) });
  const neededPad = masks?.neededPad ?? null;
  const point = { x: 0, z: 0 };
  const ctx = {
    layout,
    padded,
    biomes,
    activeVerts: masks?.activeVerts ?? null,
    interiorSpan,
    point,
  };
  for (let row = -1; row <= cellsZ + 1; row += 1) {
    point.z = originZ + row * stepZ;
    const padRow = (row + 1) * padSpan;
    const insideRow = row >= 0 && row <= cellsZ;
    for (let col = -1; col <= cellsX + 1; col += 1) {
      const padIdx = padRow + col + 1;
      if (neededPad && neededPad[padIdx] !== 1) continue;
      point.x = originX + col * stepX;
      const interiorIdx = insideRow && col >= 0 && col <= cellsX ? row * interiorSpan + col : -1;
      samplePaddedCell(ctx, padIdx, interiorIdx);
    }
  }
  return { padded, biomes };
}

interface GridWriteState {
  readonly layout: WorldMapLayout;
  readonly padded: Float32Array;
  readonly biomes: readonly (BiomeWeights | undefined)[];
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly heights: Float32Array;
  readonly splat: readonly Float32Array[];
  readonly activeVerts: Uint8Array | null;
  readonly skipCoveredHeights: boolean;
  readonly padSpan: number;
  readonly inv2X: number;
  readonly inv2Z: number;
  readonly point: { x: number; z: number };
  minY: number;
  maxY: number;
}

function writeGridVertex(state: GridWriteState, index: number, padIdx: number): void {
  const base3 = index * 3;
  const height = state.padded[padIdx] ?? 0;
  if (state.activeVerts && state.activeVerts[index] !== 1) {
    if (!state.skipCoveredHeights) {
      state.positions[base3] = state.point.x;
      state.positions[base3 + 1] = height;
      state.positions[base3 + 2] = state.point.z;
    }
    return;
  }
  if (height < state.minY) state.minY = height;
  if (height > state.maxY) state.maxY = height;
  const dx =
    ((state.padded[padIdx + 1] ?? height) - (state.padded[padIdx - 1] ?? height)) * state.inv2X;
  const dz =
    ((state.padded[padIdx + state.padSpan] ?? height) -
      (state.padded[padIdx - state.padSpan] ?? height)) *
    state.inv2Z;
  const invLen = 1 / Math.hypot(dx, 1, dz);
  state.positions[base3] = state.point.x;
  state.positions[base3 + 1] = height;
  state.positions[base3 + 2] = state.point.z;
  state.heights[index] = height;
  state.normals[base3] = -dx * invLen;
  state.normals[base3 + 1] = invLen;
  state.normals[base3 + 2] = -dz * invLen;
  const vertexBiomes = state.biomes[index];
  if (vertexBiomes) {
    writeSplatWeightsAt(
      state.layout,
      state.point,
      height,
      Math.hypot(dx, dz),
      vertexBiomes,
      state.splat,
      index,
    );
  }
}

export function sampleTerrainGridVertices(
  layout: WorldMapLayout,
  spec: SampledTerrainGridSpec,
  masks?: SampledGridMasks,
): SampledTerrainVertices {
  const { originX, originZ, cellsX, cellsZ, stepX, stepZ } = spec;
  const activeVerts = masks?.activeVerts ?? null;
  const skipCoveredHeights = Boolean(activeVerts && masks?.skipCoveredHeights);
  const { padded, biomes } = samplePaddedHeights(layout, spec, masks);
  const span = cellsX + 1;
  const padSpan = cellsX + 3;
  const vertexCount = span * (cellsZ + 1);
  const state: GridWriteState = {
    layout,
    padded,
    biomes,
    positions: new Float32Array(vertexCount * 3),
    normals: new Float32Array(vertexCount * 3),
    heights: new Float32Array(vertexCount),
    splat: TERRAIN_SPLAT_ATTRIBUTES.map(() => new Float32Array(vertexCount * 4)),
    activeVerts,
    skipCoveredHeights,
    padSpan,
    inv2X: 1 / (2 * stepX),
    inv2Z: 1 / (2 * stepZ),
    point: { x: 0, z: 0 },
    minY: Number.POSITIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  };
  for (let row = 0; row <= cellsZ; row += 1) {
    state.point.z = originZ + row * stepZ;
    const padRow = (row + 1) * padSpan;
    for (let col = 0; col <= cellsX; col += 1) {
      state.point.x = originX + col * stepX;
      writeGridVertex(state, row * span + col, padRow + col + 1);
    }
  }
  const bounds: TerrainSurfaceBounds = {
    min: [originX, state.minY, originZ],
    max: [originX + cellsX * stepX, state.maxY, originZ + cellsZ * stepZ],
  };
  return {
    positions: state.positions,
    normals: state.normals,
    splat: state.splat,
    heights: state.heights,
    bounds,
  };
}

function packChunkHeightField(
  heights: Float32Array,
  spec: SampledTerrainGridSpec,
  samples: number = TERRAIN_GRID.COLLIDER_SAMPLES,
): ChunkHeightField {
  const packed = new Float32Array(samples * samples);
  const span = spec.cellsX + 1;
  const maxStep = samples - 1;
  for (let row = 0; row < samples; row += 1) {
    const fz = (row / maxStep) * spec.cellsZ;
    const z0 = Math.min(spec.cellsZ - 1, Math.floor(fz));
    const vz = fz - z0;
    const row0 = z0 * span;
    const row1 = (z0 + 1) * span;
    const targetRow = (samples - 1 - row) * samples;
    for (let col = 0; col < samples; col += 1) {
      const fx = (col / maxStep) * spec.cellsX;
      const x0 = Math.min(spec.cellsX - 1, Math.floor(fx));
      const ux = fx - x0;
      const h00 = heights[row0 + x0] ?? 0;
      const h10 = heights[row0 + x0 + 1] ?? h00;
      const h01 = heights[row1 + x0] ?? h00;
      const h11 = heights[row1 + x0 + 1] ?? h10;
      const top = h00 + (h10 - h00) * ux;
      const bottom = h01 + (h11 - h01) * ux;
      packed[targetRow + col] = top + (bottom - top) * vz;
    }
  }
  return {
    originX: spec.originX,
    originZ: spec.originZ,
    sizeX: spec.cellsX * spec.stepX,
    sizeZ: spec.cellsZ * spec.stepZ,
    samples,
    heights: packed,
  };
}

export function buildTerrainSurfaceWithHeightField(
  layout: WorldMapLayout,
  key: ChunkKey,
): { readonly surface: TerrainSurface; readonly heightField: ChunkHeightField } {
  const origin = chunkOrigin(layout, key);
  const { CELLS_X, CELLS_Z } = TERRAIN_GRID;
  const spec: SampledTerrainGridSpec = {
    originX: origin.x,
    originZ: origin.z,
    cellsX: CELLS_X,
    cellsZ: CELLS_Z,
    stepX: (layout.chunkHexes * hexColumnSpacing(layout.hexRadiusM)) / CELLS_X,
    stepZ: (layout.chunkHexes * hexRowSpacing(layout.hexRadiusM)) / CELLS_Z,
  };
  const { positions, normals, splat, heights, bounds } = sampleTerrainGridVertices(layout, spec);
  const indices = new Uint32Array(CELLS_X * CELLS_Z * 6);
  const span = CELLS_X + 1;
  let offset = 0;
  for (let row = 0; row < CELLS_Z; row += 1) {
    for (let col = 0; col < CELLS_X; col += 1) {
      const lower = row * span + col;
      const upper = lower + span;
      indices[offset] = lower;
      indices[offset + 1] = lower + 1;
      indices[offset + 2] = upper;
      indices[offset + 3] = lower + 1;
      indices[offset + 4] = upper + 1;
      indices[offset + 5] = upper;
      offset += 6;
    }
  }
  return {
    surface: { positions, normals, indices, splat, bounds },
    heightField: packChunkHeightField(heights, spec),
  };
}

/**
 * Amostragem bilinear O(1) do `ChunkHeightField` já gerado (eixo Z invertido conforme `packChunkHeightField`).
 * Retorna `null` fora dos limites do chunk para o chamador cair em `sampleSurfaceHeight`.
 */
export function sampleChunkHeightField(hf: ChunkHeightField, x: number, z: number): number | null {
  if (x < hf.originX || x > hf.originX + hf.sizeX || z < hf.originZ || z > hf.originZ + hf.sizeZ) {
    return null;
  }
  const samples = hf.samples;
  if (samples < 2 || hf.heights.length < samples * samples) return null;
  const maxStep = samples - 1;
  const fx = ((x - hf.originX) / hf.sizeX) * maxStep;
  const fz = ((z - hf.originZ) / hf.sizeZ) * maxStep;
  const x0 = Math.min(samples - 2, Math.max(0, Math.floor(fx)));
  const z0 = Math.min(samples - 2, Math.max(0, Math.floor(fz)));
  const ux = fx - x0;
  const vz = fz - z0;
  const r0 = (samples - 1 - z0) * samples;
  const r1 = (samples - 1 - (z0 + 1)) * samples;
  const h00 = hf.heights[r0 + x0] ?? 0;
  const h10 = hf.heights[r0 + x0 + 1] ?? h00;
  const h01 = hf.heights[r1 + x0] ?? h00;
  const h11 = hf.heights[r1 + x0 + 1] ?? h10;
  const top = h00 + (h10 - h00) * ux;
  const bottom = h01 + (h11 - h01) * ux;
  return top + (bottom - top) * vz;
}
