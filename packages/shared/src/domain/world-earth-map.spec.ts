import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID } from '../schemas/world-sync.schemas';
import {
  earthCoordinatesAt,
  localSolarHour,
  worldEarthAnchor,
  worldPointForEarth,
  wrapLatitude,
  wrapLongitude,
} from './world-earth-map';
import { getWorldMapLayout, worldPeriod } from './world-map-layout';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

describe('world-earth-map', () => {
  it('prende a praça em Joinville', () => {
    const plaza = earthCoordinatesAt(layout, { x: 0, z: 0 });
    expect(plaza.latDeg).toBeCloseTo(-26.3, 9);
    expect(plaza.lonDeg).toBeCloseTo(-48.85, 9);
    expect(worldEarthAnchor(layout)).toEqual({ latDeg: -26.3, lonDeg: -48.85 });
  });

  it('leva o leste do mapa para o leste da Terra e o norte para o norte', () => {
    const period = worldPeriod(layout);
    const east = earthCoordinatesAt(layout, { x: period.x / 4, z: 0 });
    expect(east.lonDeg).toBeCloseTo(41.15, 5);
    const north = earthCoordinatesAt(layout, { x: 0, z: period.z * 0.35 });
    expect(north.latDeg).toBeGreaterThan(36);
    expect(north.latDeg).toBeLessThan(37);
  });

  it('volta ao mesmo ponto ao converter ida e volta', () => {
    for (const point of [
      { x: 0, z: 0 },
      { x: 1_234.5, z: -2_100 },
      { x: -4_900, z: 3_400 },
    ]) {
      const back = worldPointForEarth(layout, earthCoordinatesAt(layout, point));
      expect(back.x).toBeCloseTo(point.x, 6);
      expect(back.z).toBeCloseTo(point.z, 6);
    }
  });

  it('dá a volta nos polos e no antimeridiano', () => {
    expect(wrapLatitude(91)).toBeCloseTo(-89, 9);
    expect(wrapLatitude(-90)).toBe(-90);
    expect(wrapLongitude(190)).toBeCloseTo(-170, 9);
    expect(wrapLongitude(-180)).toBe(-180);
  });

  it('calcula a hora solar local pela longitude', () => {
    const noonUtc = Date.parse('2026-12-21T12:00:00Z');
    expect(localSolarHour(noonUtc, 0)).toBeCloseTo(12, 9);
    expect(localSolarHour(noonUtc, -45)).toBeCloseTo(9, 9);
    expect(localSolarHour(noonUtc, 180)).toBeCloseTo(0, 9);
  });
});
