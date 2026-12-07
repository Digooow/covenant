import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID } from '../schemas/world-sync.schemas';
import { getWorldMapLayout, worldPeriod } from './world-map-layout';
import { sampleNaturalHeight, worldSpawnPosition } from './world-terrain-field';
import {
  WORLD_SURFACE_SHAPE,
  periodicValueNoise,
  sampleSurfaceHeight,
  surfacePatchNoise,
} from './world-terrain-surface';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const period = worldPeriod(layout);
const spawn = worldSpawnPosition(layout);

describe('world-terrain-surface (relevo suave)', () => {
  it('keeps value noise inside [0, 1) and periodic over one lap', () => {
    for (const point of [
      { x: 3.3, z: -7.1 },
      { x: 2_481.9, z: 917.4 },
    ]) {
      const value = periodicValueNoise(layout, point, 19, 5);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      expect(periodicValueNoise(layout, { x: point.x + period.x, z: point.z }, 19, 5)).toBeCloseTo(
        value,
        6,
      );
      expect(surfacePatchNoise(layout, { x: point.x, z: point.z - period.z })).toBeCloseTo(
        surfacePatchNoise(layout, point),
        6,
      );
    }
  });

  it('repeats exactly after one lap and varies smoothly between close points', () => {
    const point = { x: 1_337.2, z: -2_222.8 };
    const base = sampleSurfaceHeight(layout, point);
    expect(sampleSurfaceHeight(layout, { x: point.x + period.x, z: point.z })).toBeCloseTo(base, 5);
    expect(
      Math.abs(sampleSurfaceHeight(layout, { x: point.x + 0.1, z: point.z }) - base),
    ).toBeLessThan(0.1);
  });

  it('flattens the plaza to the spawn height and blends out beyond it', () => {
    expect(sampleSurfaceHeight(layout, spawn)).toBe(spawn.y);
    const edge = { x: spawn.x + layout.plazaRadiusM - 0.5, z: spawn.z };
    expect(sampleSurfaceHeight(layout, edge)).toBeCloseTo(spawn.y, 6);
    const outside = {
      x: spawn.x + layout.plazaRadiusM + WORLD_SURFACE_SHAPE.PLAZA_BLEND_M + 40,
      z: spawn.z,
    };
    expect(Number.isFinite(sampleSurfaceHeight(layout, outside))).toBe(true);
  });

  it('leaves seas at their natural depth and never digs land below the shore', () => {
    let seaChecked = 0;
    for (let step = 0; step < 400; step += 1) {
      const point = { x: step * 97.3, z: step * 53.9 };
      const natural = sampleNaturalHeight(layout, point);
      const surface = sampleSurfaceHeight(layout, point);
      if (natural <= 0) {
        seaChecked += 1;
        expect(surface).toBeCloseTo(natural, 6);
      } else {
        expect(surface).toBeGreaterThanOrEqual(0);
      }
    }
    expect(seaChecked).toBeGreaterThan(0);
  });
});
