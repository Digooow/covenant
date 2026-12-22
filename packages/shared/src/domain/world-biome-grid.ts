import type { BiomeWeights, WorldBiome } from './world-biome-field';
import { coherentWorldWeights } from './world-biome-weights';
import { sampleClimateSite } from './world-climate-grid';
import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, worldPeriod } from './world-map-layout';
import { wrapCell } from './world-periodic-noise';

/**
 * Pesos coerentes dos biomas guardados numa grade por mapa e lidos por interpolação.
 * As regras rodam uma vez por célula; cada ponto do chão só interpola 10 números,
 * mais barato que o sorteio de ruídos antigo.
 */
export const BIOME_GRID = { CELL_M: 64 } as const;

export type VolcanicSampler = (point: PlanarPoint) => number;

interface BiomeGrid {
  readonly cellsX: number;
  readonly cellsZ: number;
  readonly biomes: readonly WorldBiome[];
  readonly weights: readonly Float32Array[];
}

const GRID_CACHE = new WeakMap<WorldMapLayout, BiomeGrid>();

function buildBiomeGrid(
  layout: WorldMapLayout,
  biomes: readonly WorldBiome[],
  volcanicAt: VolcanicSampler,
): BiomeGrid {
  const period = worldPeriod(layout);
  const cellsX = Math.max(1, Math.round(period.x / BIOME_GRID.CELL_M));
  const cellsZ = Math.max(1, Math.round(period.z / BIOME_GRID.CELL_M));
  const weights = biomes.map(() => new Float32Array(cellsX * cellsZ));
  for (let j = 0; j < cellsZ; j += 1) {
    for (let i = 0; i < cellsX; i += 1) {
      const center = { x: ((i + 0.5) * period.x) / cellsX, z: ((j + 0.5) * period.z) / cellsZ };
      const cell = coherentWorldWeights({
        site: sampleClimateSite(layout, center),
        volcanic: volcanicAt(center),
      });
      biomes.forEach((biome, b) => {
        const column = weights[b];
        if (column) column[j * cellsX + i] = cell[biome];
      });
    }
  }
  return { cellsX, cellsZ, biomes, weights };
}

/** Pesos coerentes interpolados no ponto (somam 1). */
export function sampleGridBiomeWeights(
  layout: WorldMapLayout,
  point: PlanarPoint,
  biomes: readonly WorldBiome[],
  volcanicAt: VolcanicSampler,
): Record<WorldBiome, number> {
  let grid = GRID_CACHE.get(layout);
  if (!grid) {
    grid = buildBiomeGrid(layout, biomes, volcanicAt);
    GRID_CACHE.set(layout, grid);
  }
  const period = worldPeriod(layout);
  const gx = (point.x / period.x) * grid.cellsX - 0.5;
  const gz = (point.z / period.z) * grid.cellsZ - 0.5;
  const i0 = Math.floor(gx);
  const j0 = Math.floor(gz);
  const tx = gx - i0;
  const tz = gz - j0;
  const x0 = wrapCell(i0, grid.cellsX);
  const x1 = wrapCell(i0 + 1, grid.cellsX);
  const row0 = wrapCell(j0, grid.cellsZ) * grid.cellsX;
  const row1 = wrapCell(j0 + 1, grid.cellsZ) * grid.cellsX;
  const out = {} as Record<WorldBiome, number>;
  grid.biomes.forEach((biome, b) => {
    const column = grid.weights[b];
    if (!column) return;
    const top = (column[row0 + x0] ?? 0) * (1 - tx) + (column[row0 + x1] ?? 0) * tx;
    const bottom = (column[row1 + x0] ?? 0) * (1 - tx) + (column[row1 + x1] ?? 0) * tx;
    out[biome] = top * (1 - tz) + bottom * tz;
  });
  return out satisfies BiomeWeights;
}
