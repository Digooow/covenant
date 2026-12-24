import type { BiomeWeights, WorldBiome } from './world-biome-field';
import { coherentWorldWeights } from './world-biome-weights';
import { sampleClimateSite } from './world-climate-grid';
import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, worldPeriod } from './world-map-layout';
import { wrapCell } from './world-periodic-noise';

/**
 * Pesos coerentes dos biomas numa grade fina lida por interpolação, calculada em ladrilhos
 * só onde alguém pergunta (perto do jogador), para servir também ao planeta de 200 km
 * (docs/design-de-jogo/coerencia-bioma-relevo-clima.md §12). As regras rodam uma vez por
 * célula; cada ponto do chão só interpola 10 números.
 */
export const BIOME_GRID = {
  /** A célula cresce com o planeta: ~1/800 da volta leste–oeste, entre os limites abaixo. */
  CELLS_PER_PLANET: 800,
  MIN_CELL_M: 32,
  MAX_CELL_M: 256,
  TILE_CELLS: 32,
  /** Cabe o planeta de 200 km inteiro (~625 ladrilhos, ~27 MB): o horizonte não recalcula ladrilho. */
  MAX_TILES: 640,
} as const;

export type VolcanicSampler = (point: PlanarPoint) => number;

interface BiomeTiles {
  readonly cellsX: number;
  readonly cellsZ: number;
  readonly cellM: number;
  readonly biomes: readonly WorldBiome[];
  readonly volcanicAt: VolcanicSampler;
  readonly tiles: Map<number, Float32Array>;
}

const TILES_CACHE = new WeakMap<WorldMapLayout, BiomeTiles>();

function tilesFor(
  layout: WorldMapLayout,
  biomes: readonly WorldBiome[],
  volcanicAt: VolcanicSampler,
): BiomeTiles {
  const cached = TILES_CACHE.get(layout);
  if (cached) return cached;
  const period = worldPeriod(layout);
  const target = period.x / BIOME_GRID.CELLS_PER_PLANET;
  const cellM = Math.min(BIOME_GRID.MAX_CELL_M, Math.max(BIOME_GRID.MIN_CELL_M, target));
  const entry: BiomeTiles = {
    cellsX: Math.max(1, Math.round(period.x / cellM)),
    cellsZ: Math.max(1, Math.round(period.z / cellM)),
    cellM,
    biomes,
    volcanicAt,
    tiles: new Map(),
  };
  TILES_CACHE.set(layout, entry);
  return entry;
}

function buildTile(layout: WorldMapLayout, grid: BiomeTiles, ti: number, tj: number): Float32Array {
  const period = worldPeriod(layout);
  const size = BIOME_GRID.TILE_CELLS;
  const count = grid.biomes.length;
  const values = new Float32Array(size * size * count);
  for (let dj = 0; dj < size; dj += 1) {
    for (let di = 0; di < size; di += 1) {
      const i = ti * size + di;
      const j = tj * size + dj;
      const center = {
        x: ((i + 0.5) * period.x) / grid.cellsX,
        z: ((j + 0.5) * period.z) / grid.cellsZ,
      };
      const cell = coherentWorldWeights({
        site: sampleClimateSite(layout, center, grid.cellM / 2),
        volcanic: grid.volcanicAt(center),
      });
      const base = (dj * size + di) * count;
      grid.biomes.forEach((biome, b) => {
        values[base + b] = cell[biome];
      });
    }
  }
  return values;
}

function tileValues(
  layout: WorldMapLayout,
  grid: BiomeTiles,
  ti: number,
  tj: number,
): Float32Array {
  const key = tj * 65_536 + ti;
  const hit = grid.tiles.get(key);
  if (hit) return hit;
  const built = buildTile(layout, grid, ti, tj);
  grid.tiles.set(key, built);
  if (grid.tiles.size > BIOME_GRID.MAX_TILES) {
    const oldest = grid.tiles.keys().next().value;
    if (oldest !== undefined) grid.tiles.delete(oldest);
  }
  return built;
}

function addCell(
  layout: WorldMapLayout,
  grid: BiomeTiles,
  i: number,
  j: number,
  share: number,
  out: Record<WorldBiome, number>,
): void {
  if (share <= 0) return;
  const size = BIOME_GRID.TILE_CELLS;
  const ci = wrapCell(i, grid.cellsX);
  const cj = wrapCell(j, grid.cellsZ);
  const values = tileValues(layout, grid, Math.floor(ci / size), Math.floor(cj / size));
  const count = grid.biomes.length;
  const base = ((cj % size) * size + (ci % size)) * count;
  grid.biomes.forEach((biome, b) => {
    out[biome] += share * (values[base + b] ?? 0);
  });
}

/** Pesos coerentes interpolados no ponto (somam 1). */
export function sampleGridBiomeWeights(
  layout: WorldMapLayout,
  point: PlanarPoint,
  biomes: readonly WorldBiome[],
  volcanicAt: VolcanicSampler,
): Record<WorldBiome, number> {
  const grid = tilesFor(layout, biomes, volcanicAt);
  const period = worldPeriod(layout);
  const gx = (point.x / period.x) * grid.cellsX - 0.5;
  const gz = (point.z / period.z) * grid.cellsZ - 0.5;
  const i0 = Math.floor(gx);
  const j0 = Math.floor(gz);
  const tx = gx - i0;
  const tz = gz - j0;
  const out = Object.fromEntries(biomes.map((biome) => [biome, 0])) as Record<WorldBiome, number>;
  addCell(layout, grid, i0, j0, (1 - tx) * (1 - tz), out);
  addCell(layout, grid, i0 + 1, j0, tx * (1 - tz), out);
  addCell(layout, grid, i0, j0 + 1, (1 - tx) * tz, out);
  addCell(layout, grid, i0 + 1, j0 + 1, tx * tz, out);
  return out satisfies BiomeWeights;
}
