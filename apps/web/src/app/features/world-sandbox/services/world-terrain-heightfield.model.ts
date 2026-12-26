import {
  type BiomeWeights,
  type WorldMapLayout,
  hexColumnSpacing,
  hexRowSpacing,
  sampleBiomeWeights,
  sampleSurfaceHeight,
} from '@covenant/shared';
import type { ChunkKey } from './world-hex-chunk.model';
import { TERRAIN_SPLAT_ATTRIBUTES, type TerrainSplatWeights } from './world-terrain-layers';
import {
  type ChunkHeightField,
  type SampledTerrainGridSpec,
  TERRAIN_GRID,
  type TerrainSurface,
  type TerrainSurfaceBounds,
  chunkOrigin,
  splatWeightsAt,
} from './world-terrain-surface.model';

export interface SampledTerrainVertices {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly splat: readonly Float32Array[];
  readonly heights: Float32Array;
  readonly bounds: TerrainSurfaceBounds;
}

export function samplePaddedHeights(
  layout: WorldMapLayout,
  spec: SampledTerrainGridSpec,
): { readonly padded: Float32Array; readonly biomes: readonly BiomeWeights[] } {
  const { originX, originZ, cellsX, cellsZ, stepX, stepZ } = spec;
  const padSpan = cellsX + 3;
  const padded = new Float32Array(padSpan * (cellsZ + 3));
  const interiorCount = (cellsX + 1) * (cellsZ + 1);
  const biomes = Array.from<BiomeWeights>({ length: interiorCount });
  const interiorSpan = cellsX + 1;
  for (let row = -1; row <= cellsZ + 1; row += 1) {
    const z = originZ + row * stepZ;
    const padRow = (row + 1) * padSpan;
    const insideRow = row >= 0 && row <= cellsZ;
    for (let col = -1; col <= cellsX + 1; col += 1) {
      const point = { x: originX + col * stepX, z };
      if (insideRow && col >= 0 && col <= cellsX) {
        const b = sampleBiomeWeights(layout, point);
        biomes[row * interiorSpan + col] = b;
        padded[padRow + col + 1] = sampleSurfaceHeight(layout, point, b);
      } else {
        padded[padRow + col + 1] = sampleSurfaceHeight(layout, point);
      }
    }
  }
  return { padded, biomes };
}

function writeSplatVertex(
  splat: readonly Float32Array[],
  vertexIndex: number,
  weights: TerrainSplatWeights,
): void {
  const base4 = vertexIndex * 4;
  for (let group = 0; group < TERRAIN_SPLAT_ATTRIBUTES.length; group += 1) {
    const layers = TERRAIN_SPLAT_ATTRIBUTES[group]?.layers;
    const target = splat[group];
    if (!layers || !target) continue;
    target[base4] = weights[layers[0]];
    target[base4 + 1] = weights[layers[1]];
    target[base4 + 2] = weights[layers[2]];
    target[base4 + 3] = weights[layers[3]];
  }
}

export function sampleTerrainGridVertices(
  layout: WorldMapLayout,
  spec: SampledTerrainGridSpec,
): SampledTerrainVertices {
  const { originX, originZ, cellsX, cellsZ, stepX, stepZ } = spec;
  const { padded, biomes } = samplePaddedHeights(layout, spec);
  const span = cellsX + 1;
  const padSpan = cellsX + 3;
  const vertexCount = span * (cellsZ + 1);
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const heights = new Float32Array(vertexCount);
  const splat = TERRAIN_SPLAT_ATTRIBUTES.map(() => new Float32Array(vertexCount * 4));
  const inv2X = 1 / (2 * stepX);
  const inv2Z = 1 / (2 * stepZ);
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (let row = 0; row <= cellsZ; row += 1) {
    const z = originZ + row * stepZ;
    const padRow = (row + 1) * padSpan;
    for (let col = 0; col <= cellsX; col += 1) {
      const index = row * span + col;
      const x = originX + col * stepX;
      const height = padded[padRow + col + 1] ?? 0;
      if (height < minY) minY = height;
      if (height > maxY) maxY = height;
      const dx = ((padded[padRow + col + 2] ?? height) - (padded[padRow + col] ?? height)) * inv2X;
      const dz =
        ((padded[padRow + padSpan + col + 1] ?? height) -
          (padded[padRow - padSpan + col + 1] ?? height)) *
        inv2Z;
      const invLen = 1 / Math.hypot(dx, 1, dz);
      const base3 = index * 3;
      positions[base3] = x;
      positions[base3 + 1] = height;
      positions[base3 + 2] = z;
      heights[index] = height;
      normals[base3] = -dx * invLen;
      normals[base3 + 1] = invLen;
      normals[base3 + 2] = -dz * invLen;
      const weights = splatWeightsAt(layout, { x, z }, height, { dx, dz }, biomes[index]);
      writeSplatVertex(splat, index, weights);
    }
  }
  const bounds: TerrainSurfaceBounds = {
    min: [originX, minY, originZ],
    max: [originX + cellsX * stepX, maxY, originZ + cellsZ * stepZ],
  };
  return { positions, normals, splat, heights, bounds };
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
