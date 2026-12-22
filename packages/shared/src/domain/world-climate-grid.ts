import { earthCoordinatesAt } from './world-earth-map';
import {
  CLIMATE_FIELD,
  type ClimateSample,
  type HeightSampler,
  baseMoisture,
  latitudeMoistureShift,
  prevailingWindFromEast,
  shiftFromRise,
  temperatureAt,
} from './world-climate-field';
import { type PlanarPoint } from './world-hex-grid';
import { sampleMacroHeight } from './world-macro-relief';
import { type WorldMapLayout, worldPeriod } from './world-map-layout';
import { wrapCell } from './world-periodic-noise';

/**
 * Grade grossa do clima por mapa (docs/design-de-jogo/coerencia-bioma-relevo-clima.md §1):
 * altura e inclinação do relevo macro, distância do mar e umidade com sombra de chuva.
 * Construída uma vez por mapa e lida por interpolação.
 */
/** Clima lido só da grade grossa (barato), com a inclinação do relevo macro. */
export interface ClimateSite extends ClimateSample {
  readonly slopeDeg: number;
}

interface ClimateGrid {
  readonly cellsX: number;
  readonly cellsZ: number;
  readonly cellM: number;
  readonly heightM: Float32Array;
  readonly slopeDeg: Float32Array;
  readonly seaDistanceM: Float32Array;
  readonly moisture: Float32Array;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

const GRID_CACHE = new WeakMap<WorldMapLayout, WeakMap<HeightSampler, ClimateGrid>>();

function chamferPass(dist: Float32Array, cellsX: number, cellsZ: number, cellM: number): void {
  const diagonal = cellM * Math.SQRT2;
  const neighbors: readonly (readonly [number, number, number])[] = [
    [-1, 0, cellM],
    [0, -1, cellM],
    [-1, -1, diagonal],
    [1, -1, diagonal],
  ];
  for (let j = 0; j < cellsZ; j += 1) {
    for (let i = 0; i < cellsX; i += 1) {
      relaxCell(dist, cellsX, cellsZ, i, j, neighbors);
    }
  }
  const mirrored = neighbors.map(([di, dj, cost]) => [-di, -dj, cost] as const);
  for (let j = cellsZ - 1; j >= 0; j -= 1) {
    for (let i = cellsX - 1; i >= 0; i -= 1) {
      relaxCell(dist, cellsX, cellsZ, i, j, mirrored);
    }
  }
}

function relaxCell(
  dist: Float32Array,
  cellsX: number,
  cellsZ: number,
  i: number,
  j: number,
  neighbors: readonly (readonly [number, number, number])[],
): void {
  const index = j * cellsX + i;
  let best = dist[index] ?? 0;
  for (const [di, dj, cost] of neighbors) {
    const other = dist[wrapCell(j + dj, cellsZ) * cellsX + wrapCell(i + di, cellsX)] ?? 0;
    best = Math.min(best, other + cost);
  }
  dist[index] = best;
}

function gridIndex(grid: Pick<ClimateGrid, 'cellsX' | 'cellsZ'>, i: number, j: number): number {
  return wrapCell(j, grid.cellsZ) * grid.cellsX + wrapCell(i, grid.cellsX);
}

function gridSlopeDeg(grid: ClimateGrid, i: number, j: number): number {
  const h = (di: number, dj: number): number => grid.heightM[gridIndex(grid, i + di, j + dj)] ?? 0;
  const rise = Math.hypot(h(1, 0) - h(-1, 0), h(0, 1) - h(0, -1)) / (2 * grid.cellM);
  return (Math.atan(rise) * 180) / Math.PI;
}

function gridReliefShift(grid: ClimateGrid, i: number, j: number, upwind: 1 | -1): number {
  const here = grid.heightM[gridIndex(grid, i, j)] ?? 0;
  const reach = Math.ceil(CLIMATE_FIELD.SHADOW_PROBE_M / grid.cellM);
  let barrier = 0;
  for (let step = 1; step <= reach; step += 1) {
    barrier = Math.max(barrier, (grid.heightM[gridIndex(grid, i + upwind * step, j)] ?? 0) - here);
  }
  const ahead = grid.heightM[gridIndex(grid, i - upwind, j)] ?? 0;
  return shiftFromRise(barrier, ahead - here);
}

function emptyGrid(layout: WorldMapLayout): ClimateGrid {
  const period = worldPeriod(layout);
  const cellsX = Math.max(1, Math.round(period.x / CLIMATE_FIELD.GRID_CELL_M));
  const cellsZ = Math.max(1, Math.round(period.z / CLIMATE_FIELD.GRID_CELL_M));
  const size = cellsX * cellsZ;
  return {
    cellsX,
    cellsZ,
    cellM: period.x / cellsX,
    heightM: new Float32Array(size),
    slopeDeg: new Float32Array(size),
    seaDistanceM: new Float32Array(size),
    moisture: new Float32Array(size),
  };
}

function buildClimateGrid(layout: WorldMapLayout, heightAt: HeightSampler): ClimateGrid {
  const period = worldPeriod(layout);
  const grid = emptyGrid(layout);
  const { cellsX, cellsZ, cellM } = grid;
  const centers: PlanarPoint[] = [];
  for (let j = 0; j < cellsZ; j += 1) {
    for (let i = 0; i < cellsX; i += 1) {
      const center = { x: (i + 0.5) * cellM, z: ((j + 0.5) * period.z) / cellsZ };
      const height = heightAt(center);
      centers.push(center);
      grid.heightM[j * cellsX + i] = height;
      grid.seaDistanceM[j * cellsX + i] = height < layout.waterLevelM ? 0 : Infinity;
    }
  }
  chamferPass(grid.seaDistanceM, cellsX, cellsZ, cellM);
  chamferPass(grid.seaDistanceM, cellsX, cellsZ, cellM);
  centers.forEach((center, index) => {
    const i = index % cellsX;
    const j = Math.floor(index / cellsX);
    const sea = grid.seaDistanceM[index] ?? Infinity;
    const lat = earthCoordinatesAt(layout, center).latDeg;
    grid.slopeDeg[index] = gridSlopeDeg(grid, i, j);
    grid.moisture[index] = clamp01(
      baseMoisture(layout, center) +
        latitudeMoistureShift(lat) +
        CLIMATE_FIELD.SEA_BONUS * Math.exp(-sea / CLIMATE_FIELD.SEA_REACH_M) +
        gridReliefShift(grid, i, j, prevailingWindFromEast(lat)),
    );
  });
  return grid;
}

function climateGridFor(layout: WorldMapLayout, heightAt: HeightSampler): ClimateGrid {
  let perLayout = GRID_CACHE.get(layout);
  if (!perLayout) {
    perLayout = new WeakMap();
    GRID_CACHE.set(layout, perLayout);
  }
  const cached = perLayout.get(heightAt);
  if (cached) return cached;
  const grid = buildClimateGrid(layout, heightAt);
  perLayout.set(heightAt, grid);
  return grid;
}

function bilinear(grid: ClimateGrid, values: Float32Array, gx: number, gz: number): number {
  const i0 = Math.floor(gx);
  const j0 = Math.floor(gz);
  const tx = gx - i0;
  const tz = gz - j0;
  const at = (i: number, j: number): number => values[gridIndex(grid, i, j)] ?? 0;
  const top = at(i0, j0) * (1 - tx) + at(i0 + 1, j0) * tx;
  const bottom = at(i0, j0 + 1) * (1 - tx) + at(i0 + 1, j0 + 1) * tx;
  return top * (1 - tz) + bottom * tz;
}

const DEFAULT_SAMPLERS = new WeakMap<WorldMapLayout, HeightSampler>();

function defaultSamplerFor(layout: WorldMapLayout): HeightSampler {
  const cached = DEFAULT_SAMPLERS.get(layout);
  if (cached) return cached;
  const sampler: HeightSampler = (probe) => sampleMacroHeight(layout, probe);
  DEFAULT_SAMPLERS.set(layout, sampler);
  return sampler;
}

/**
 * Clima completo do ponto. `heightAt` é o relevo sem bioma (padrão: `sampleMacroHeight`);
 * passe sempre a mesma função para reaproveitar a grade do mapa.
 */
export function sampleWorldClimate(
  layout: WorldMapLayout,
  point: PlanarPoint,
  heightAt: HeightSampler = defaultSamplerFor(layout),
): ClimateSample {
  const grid = climateGridFor(layout, heightAt);
  const period = worldPeriod(layout);
  const gx = (point.x / period.x) * grid.cellsX - 0.5;
  const gz = (point.z / period.z) * grid.cellsZ - 0.5;
  const latDeg = earthCoordinatesAt(layout, point).latDeg;
  const heightM = heightAt(point);
  return {
    latDeg,
    heightM,
    temperatureC: temperatureAt(latDeg, heightM),
    moisture: bilinear(grid, grid.moisture, gx, gz),
    seaDistanceM: bilinear(grid, grid.seaDistanceM, gx, gz),
  };
}

/** Clima e inclinação só pela grade do relevo macro: o caminho barato do seletor de biomas. */
export function sampleClimateSite(layout: WorldMapLayout, point: PlanarPoint): ClimateSite {
  const grid = climateGridFor(layout, defaultSamplerFor(layout));
  const period = worldPeriod(layout);
  const gx = (point.x / period.x) * grid.cellsX - 0.5;
  const gz = (point.z / period.z) * grid.cellsZ - 0.5;
  const latDeg = earthCoordinatesAt(layout, point).latDeg;
  const heightM = bilinear(grid, grid.heightM, gx, gz);
  return {
    latDeg,
    heightM,
    temperatureC: temperatureAt(latDeg, heightM),
    moisture: bilinear(grid, grid.moisture, gx, gz),
    seaDistanceM: bilinear(grid, grid.seaDistanceM, gx, gz),
    slopeDeg: bilinear(grid, grid.slopeDeg, gx, gz),
  };
}
