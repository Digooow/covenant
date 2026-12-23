import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID } from '../schemas/world-sync.schemas';
import {
  CLIMATE_FIELD,
  type HeightSampler,
  coarseCellM,
  latitudeMoistureShift,
  latitudeTemperatureC,
  prevailingWindFromEast,
  reliefMoistureShift,
  temperatureAt,
} from './world-climate-field';
import { samplePermanentSnow, sampleWorldClimate } from './world-climate-grid';
import { worldPointForEarth } from './world-earth-map';
import { getWorldMapLayout, worldPeriod } from './world-map-layout';
import { sampleNaturalHeight } from './world-terrain-field';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const period = worldPeriod(layout);

function pointAtLatitude(latDeg: number, x = 0): { x: number; z: number } {
  return { x, z: worldPointForEarth(layout, { latDeg, lonDeg: 0 }).z };
}

describe('world-climate-field (temperatura e umidade do gerador)', () => {
  it('segue a média anual real por latitude, simétrica nos dois hemisférios', () => {
    expect(latitudeTemperatureC(0)).toBe(27);
    expect(latitudeTemperatureC(90)).toBe(-27);
    expect(latitudeTemperatureC(-35)).toBeCloseTo(latitudeTemperatureC(35));
    for (let lat = 0; lat < 90; lat += 5) {
      expect(latitudeTemperatureC(lat + 5)).toBeLessThanOrEqual(latitudeTemperatureC(lat));
    }
  });

  it('esfria com a altitude pela queda configurada', () => {
    expect(temperatureAt(0, 100)).toBeCloseTo(27 - 100 * CLIMATE_FIELD.LAPSE_C_PER_M);
    expect(temperatureAt(0, -3)).toBe(27);
  });

  it('usa alísios de leste, ventos de oeste nas médias latitudes e leste no polo', () => {
    expect(prevailingWindFromEast(15)).toBe(1);
    expect(prevailingWindFromEast(-45)).toBe(-1);
    expect(prevailingWindFromEast(75)).toBe(1);
  });

  it('deixa o equador úmido e o cinturão subtropical seco', () => {
    expect(latitudeMoistureShift(2)).toBeGreaterThan(0.2);
    expect(latitudeMoistureShift(-25)).toBeLessThan(-0.25);
    expect(latitudeMoistureShift(50)).toBeGreaterThan(0);
  });

  it('seca o lado da serra protegido do vento (sombra de chuva)', () => {
    const point = pointAtLatitude(45);
    const ridgeWest: HeightSampler = (probe) =>
      Math.abs(probe.x - (point.x - 500)) < 200 ? 300 : 0;
    const flat: HeightSampler = () => 0;
    expect(reliefMoistureShift(layout, point, ridgeWest)).toBeCloseTo(-CLIMATE_FIELD.SHADOW_MAX);
    expect(reliefMoistureShift(layout, point, flat)).toBe(0);
  });

  it('marca o mar com distância zero e mede a costa em metros', () => {
    const samples = Array.from({ length: 400 }, (_, index) => ({
      x: (index * 997) % period.x,
      z: (index * 613) % period.z,
    }));
    const sea = samples.find((point) => sampleNaturalHeight(layout, point) < -0.3);
    expect(sea).toBeDefined();
    if (!sea) return;
    expect(sampleWorldClimate(layout, sea).seaDistanceM).toBeLessThan(coarseCellM(layout));
    const inland = samples
      .map((point) => sampleWorldClimate(layout, point).seaDistanceM)
      .reduce((max, value) => Math.max(max, value), 0);
    expect(inland).toBeGreaterThan(300);
  });

  it('fica entre 0 e 1, sem emenda na volta do mapa, e o equador é mais quente que o polo', () => {
    const point = { x: 1_234, z: -2_345 };
    const wrapped = { x: point.x + period.x, z: point.z - period.z };
    const a = sampleWorldClimate(layout, point);
    const b = sampleWorldClimate(layout, wrapped);
    expect(a.moisture).toBeGreaterThanOrEqual(0);
    expect(a.moisture).toBeLessThanOrEqual(1);
    expect(b.moisture).toBeCloseTo(a.moisture, 4);
    expect(b.temperatureC).toBeCloseTo(a.temperatureC, 4);
    const equator = sampleWorldClimate(layout, pointAtLatitude(0, 300));
    const pole = sampleWorldClimate(layout, pointAtLatitude(-85, 300));
    expect(equator.temperatureC).toBeGreaterThan(pole.temperatureC + 30);
  });
});

describe('samplePermanentSnow (neve eterna)', () => {
  it('cobre o polo e deixa o equador sem neve', () => {
    expect(samplePermanentSnow(layout, pointAtLatitude(-88, 200))).toBeGreaterThan(0.9);
    expect(samplePermanentSnow(layout, pointAtLatitude(2, 200))).toBe(0);
  });
});
