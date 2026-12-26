import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID } from '../schemas/world-sync.schemas';
import { getWorldMapLayout, worldPeriod } from './world-map-layout';
import { sampleNaturalHeight } from './world-terrain-field';
import {
  WORLD_HYDROLOGY,
  computeHydrologyGrid,
  hydrologyMoistureBonus,
  sampleLakeAt,
  sampleRiverAt,
  verifyAllLandDrainsToWater,
} from './world-hydrology';

function buildMountainAndBasinGrid(width: number, height: number): Float64Array {
  const heights = new Float64Array(width * height);
  for (let z = 0; z < height; z += 1) {
    for (let x = 0; x < width; x += 1) {
      let h = -2;
      if (x >= 1 && x <= width - 2 && z >= 1 && z <= height - 2) {
        // Declive geral de oeste (montanha) para leste (mar)
        const ridge = 40 - x * 2.2 + Math.abs(z - height / 2) * 0.9;
        // Bacia fechada (lago) no centro-norte
        const distBasin = Math.hypot(x - 8, z - 6);
        const pit = distBasin < 2.2 ? 9 - (2.2 - distBasin) * 2.5 : 0;
        h = distBasin < 2.2 ? Math.max(8, ridge - pit) : Math.max(2, ridge);
      }
      heights[z * width + x] = h;
    }
  }
  return heights;
}

describe('world-hydrology (MEL-73 / MEL-45)', () => {
  it('drains 100% of land cells monotonically on synthetic mountain + basin grid', () => {
    const width = 18;
    const height = 14;
    const grid = computeHydrologyGrid({
      width,
      height,
      cellSizeM: WORLD_HYDROLOGY.GRID_STEP_M,
      heights: buildMountainAndBasinGrid(width, height),
      seaLevelM: 0,
      riverThreshold: 4,
      periodic: false,
    });

    expect(verifyAllLandDrainsToWater(grid)).toBe(true);
    expect(grid.rivers.length).toBeGreaterThan(0);
    expect(grid.springs.length).toBeGreaterThan(0);
    expect(grid.lakes.length).toBeGreaterThan(0);

    for (const idx of grid.rivers) {
      const cx = idx % width;
      const cz = Math.trunc(idx / width);
      const river = sampleRiverAt(grid, cx * grid.cellSizeM + 1, cz * grid.cellSizeM + 1);
      expect(river).not.toBeNull();
      expect(river?.widthM).toBeGreaterThanOrEqual(WORLD_HYDROLOGY.MIN_RIVER_WIDTH_M);
      expect(river?.widthM).toBeLessThanOrEqual(WORLD_HYDROLOGY.MAX_RIVER_WIDTH_M);
      expect(Math.hypot(river?.dirX ?? 0, river?.dirZ ?? 0)).toBeCloseTo(1, 5);
      expect(river?.currentSpeedMps).toBeGreaterThanOrEqual(WORLD_HYDROLOGY.MIN_CURRENT_SPEED_MPS);
      expect(river?.currentSpeedMps).toBeLessThanOrEqual(WORLD_HYDROLOGY.MAX_CURRENT_SPEED_MPS);
    }
  });

  it('assigns uniform lakeLevelM and minimum depth across a depression basin', () => {
    const width = 11;
    const height = 11;
    const heights = new Float64Array(width * height).fill(12);
    for (let x = 0; x < width; x += 1) {
      heights[x] = 0;
      heights[(height - 1) * width + x] = 0;
    }
    for (let z = 0; z < height; z += 1) {
      heights[z * width] = 0;
      heights[z * width + (width - 1)] = 0;
    }
    // Lago central com borda de transbordo em 12 m e fundo entre 6 e 9 m
    const lakeCells = [
      [4, 4, 9],
      [5, 4, 8],
      [6, 4, 9],
      [4, 5, 8],
      [5, 5, 6],
      [6, 5, 7],
      [4, 6, 9],
      [5, 6, 8],
      [6, 6, 9],
    ] as const;
    for (const [x, z, h] of lakeCells) {
      heights[z * width + x] = h;
    }

    const grid = computeHydrologyGrid({
      width,
      height,
      cellSizeM: 32,
      heights,
      seaLevelM: 0,
      riverThreshold: 6,
    });

    expect(verifyAllLandDrainsToWater(grid)).toBe(true);
    expect(grid.lakes).toHaveLength(lakeCells.length);

    const refLevel = grid.lakeLevelM[lakeCells[0][1] * width + lakeCells[0][0]];
    expect(refLevel).toBeCloseTo(12, 4);

    for (const [x, z] of lakeCells) {
      const lake = sampleLakeAt(grid, x * 32 + 5, z * 32 + 5);
      expect(lake).not.toBeNull();
      expect(lake?.levelM).toBeCloseTo(refLevel ?? 0, 6);
      expect(lake?.depthM).toBeGreaterThanOrEqual(WORLD_HYDROLOGY.LAKE_MIN_DEPTH_M);
    }
    expect(sampleLakeAt(grid, 32 + 2, 32 + 2)).toBeNull();
    expect(sampleLakeAt(grid, Number.NaN, 10)).toBeNull();
    expect(sampleRiverAt(grid, 5 * 32 + 2, 5 * 32 + 2)).toBeNull();
  });

  it('detects springs and waterfalls on a synthetic steep cliff channel', () => {
    const width = 9;
    const height = 9;
    const heights = new Float64Array(width * height);
    for (let z = 0; z < height; z += 1) {
      for (let x = 0; x < width; x += 1) {
        if (x === width - 1) {
          heights[z * width + x] = 0;
          continue;
        }
        // Platô alto (x <= 3) caindo bruscamente em x = 4 (degrau de 30 m em 32 m -> inclinação ~0.94)
        const base = x <= 3 ? 42 - x * 1.5 : 8 - (x - 4) * 1.2;
        const valley = Math.abs(z - 4) * 2.5;
        heights[z * width + x] = base + valley;
      }
    }

    const grid = computeHydrologyGrid({
      width,
      height,
      cellSizeM: 32,
      heights,
      seaLevelM: 0,
      riverThreshold: 3,
    });

    expect(verifyAllLandDrainsToWater(grid)).toBe(true);
    expect(grid.springs.length).toBeGreaterThan(0);
    expect(grid.waterfalls.length).toBeGreaterThan(0);
    const hasCliffDrop = grid.waterfalls.some(
      (idx) => idx % width === 3 && Math.trunc(idx / width) === 4,
    );
    expect(hasCliffDrop).toBe(true);
  });

  it('drains 100% of land on a real patch of sampleNaturalHeight and is deterministic', () => {
    const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
    const period = worldPeriod(layout);
    const width = 32;
    const height = 32;
    const stepM = period.x / width;
    const heights = new Float64Array(width * height);
    for (let z = 0; z < height; z += 1) {
      for (let x = 0; x < width; x += 1) {
        heights[z * width + x] = sampleNaturalHeight(layout, {
          x: (x - width / 2) * stepM,
          z: (z - height / 2) * (period.z / height),
        });
      }
    }

    const runA = computeHydrologyGrid({
      width,
      height,
      cellSizeM: 32,
      heights,
      seaLevelM: layout.waterLevelM,
      riverThreshold: 6,
      periodic: true,
    });
    const runB = computeHydrologyGrid({
      width,
      height,
      cellSizeM: 32,
      heights,
      seaLevelM: layout.waterLevelM,
      riverThreshold: 6,
      periodic: true,
    });

    expect(verifyAllLandDrainsToWater(runA)).toBe(true);
    expect(runA.filledHeights).toEqual(runB.filledHeights);
    expect(runA.flowTo).toEqual(runB.flowTo);
    expect(runA.accumulation).toEqual(runB.accumulation);
    expect(runA.rivers).toEqual(runB.rivers);
    expect(runA.lakes).toEqual(runB.lakes);
  });

  it('handles closed all-land periodic grid and rejects corrupted cycles', () => {
    const heights = new Float64Array(9).fill(10);
    heights[4] = 5;
    const grid = computeHydrologyGrid({
      width: 3,
      height: 3,
      cellSizeM: 32,
      heights,
      seaLevelM: 0,
      riverThreshold: 3,
      periodic: true,
    });
    expect(verifyAllLandDrainsToWater(grid)).toBe(true);
    expect(grid.flowTo[4]).toBe(-1);

    const tamperedFlow = new Int32Array(grid.flowTo);
    tamperedFlow[0] = 1;
    tamperedFlow[1] = 0;
    expect(verifyAllLandDrainsToWater({ ...grid, flowTo: tamperedFlow })).toBe(false);
  });

  it('computes smooth moisture bonus and validates invalid inputs', () => {
    expect(hydrologyMoistureBonus(0)).toBe(1);
    expect(hydrologyMoistureBonus(-10)).toBe(1);
    expect(hydrologyMoistureBonus(WORLD_HYDROLOGY.MOISTURE_FALLOFF_M / 2)).toBeCloseTo(0.5, 6);
    expect(hydrologyMoistureBonus(WORLD_HYDROLOGY.MOISTURE_FALLOFF_M)).toBe(0);
    expect(hydrologyMoistureBonus(999)).toBe(0);
    expect(hydrologyMoistureBonus(Number.NaN)).toBe(0);
    expect(hydrologyMoistureBonus(Number.POSITIVE_INFINITY)).toBe(0);

    expect(() => computeHydrologyGrid({ width: 0, height: 2, cellSizeM: 32, heights: [] })).toThrow(
      RangeError,
    );
    expect(() =>
      computeHydrologyGrid({ width: 2, height: 2, cellSizeM: 32, heights: [1, 2] }),
    ).toThrow(RangeError);
  });
});
