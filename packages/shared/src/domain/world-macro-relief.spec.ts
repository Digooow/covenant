import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID } from '../schemas/world-sync.schemas';
import { getWorldMapLayout, worldPeriod } from './world-map-layout';
import { MACRO_RELIEF, ridgeShape, sampleMacroRelief, steppedDepth } from './world-macro-relief';
import { sampleLandness, worldSpawnSite } from './world-terrain-field';
import { sampleSurfaceHeight } from './world-terrain-surface';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const period = worldPeriod(layout);
const GRID = 90;
const GRID_POINTS = Array.from({ length: GRID * GRID }, (_, index) => ({
  x: ((index % GRID) / GRID - 0.5) * period.x,
  z: (Math.floor(index / GRID) / GRID - 0.5) * period.z,
}));
const RELIEF = GRID_POINTS.map((point) => sampleMacroRelief(layout, point));

describe('world-macro-relief (relevo grande, doc 37 §5)', () => {
  it('is deterministic for the same point', () => {
    const point = { x: -1_269, z: -3_370 };
    expect(sampleMacroRelief(layout, point)).toBe(sampleMacroRelief(layout, point));
  });

  it('raises real mountain ranges, hundreds of metres above the coast', () => {
    const peak = Math.max(...RELIEF);
    expect(peak).toBeGreaterThan(700);
    expect(peak).toBeLessThanOrEqual(MACRO_RELIEF.RANGE.PEAK_M + MACRO_RELIEF.PLATEAU.LEVEL_M);
    const high = RELIEF.filter((height) => height > 200).length / RELIEF.length;
    expect(high).toBeGreaterThan(0.05);
  });

  it('keeps plains: a good share of the land stays almost flat', () => {
    const land = GRID_POINTS.filter((point) => sampleLandness(layout, point) > 0.5);
    const flat = land.filter((point) => Math.abs(sampleMacroRelief(layout, point)) < 15).length;
    expect(flat / land.length).toBeGreaterThan(0.15);
  });

  it('adds nothing at sea', () => {
    const sea = GRID_POINTS.filter((point) => sampleLandness(layout, point) < 0);
    expect(sea.length).toBeGreaterThan(0);
    for (const point of sea) expect(sampleMacroRelief(layout, point)).toBe(0);
  });

  it('leaves the Joinville plaza in the lowland', () => {
    const center = worldSpawnSite(layout).center;
    const inner = MACRO_RELIEF.SPAWN_CALM.INNER_M - 1;
    for (let step = 0; step < 12; step += 1) {
      const angle = (step / 12) * Math.PI * 2;
      const point = {
        x: center.x + Math.cos(angle) * inner,
        z: center.z + Math.sin(angle) * inner,
      };
      expect(sampleMacroRelief(layout, point)).toBe(0);
    }
    expect(sampleSurfaceHeight(layout, center)).toBe(worldSpawnSite(layout).height);
  });

  it('shapes thin crests and stepped canyon walls', () => {
    expect(ridgeShape(0.5)).toBe(1);
    expect(ridgeShape(0)).toBe(0);
    expect(ridgeShape(1)).toBe(0);
    const step = MACRO_RELIEF.CANYON.STEP_M;
    expect(steppedDepth(step * 0.5)).toBe(0);
    expect(steppedDepth(step * 1.5)).toBe(step);
    let previous = -1;
    for (let depth = 0; depth <= MACRO_RELIEF.CANYON.DEPTH_M; depth += 1) {
      const stepped = steppedDepth(depth);
      expect(stepped).toBeGreaterThanOrEqual(previous);
      previous = stepped;
    }
  });
});
