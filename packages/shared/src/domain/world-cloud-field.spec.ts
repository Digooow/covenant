import { describe, expect, it } from 'vitest';
import {
  cloudCharge,
  CLOUD_FIELD,
  type WorldCloud,
  cloudDriftAt,
  cloudsInRegion,
  precipitationShareAt,
} from './world-cloud-field';

const COVER = { low: 0.5, mid: 0.2, high: 0.3 };
const NOON = Date.UTC(2026, 11, 23, 15, 0, 0);

describe('campo de nuvens (MEL-71)', () => {
  it('dá as mesmas nuvens para dois clientes no mesmo instante', () => {
    const a = cloudsInRegion({ centerX: 100, centerZ: -50, timeMs: NOON, cover: COVER });
    const b = cloudsInRegion({ centerX: 100, centerZ: -50, timeMs: NOON, cover: COVER });
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(20);
  });

  it('sem cobertura não há nuvem e com céu fechado há muitas', () => {
    const none = cloudsInRegion({
      centerX: 0,
      centerZ: 0,
      timeMs: NOON,
      cover: { low: 0, mid: 0, high: 0 },
    });
    const many = cloudsInRegion({
      centerX: 0,
      centerZ: 0,
      timeMs: NOON,
      cover: { low: 1, mid: 0, high: 0 },
    });
    const some = cloudsInRegion({
      centerX: 0,
      centerZ: 0,
      timeMs: NOON,
      cover: { low: 0.3, mid: 0, high: 0 },
    });
    expect(none).toHaveLength(0);
    expect(many.length).toBeGreaterThan(some.length);
    expect(many.length).toBeLessThanOrEqual(CLOUD_FIELD.MAX_CLOUDS);
  });

  it('põe cada camada na sua altura e cirros acima de 7 km', () => {
    const clouds = cloudsInRegion({ centerX: 0, centerZ: 0, timeMs: NOON, cover: COVER });
    for (const cloud of clouds) {
      expect(cloud.topM).toBeGreaterThan(cloud.baseM);
      expect(cloud.life).toBeGreaterThanOrEqual(0);
      expect(cloud.life).toBeLessThanOrEqual(1);
      if (cloud.layer === 'high') expect(cloud.baseM).toBeGreaterThan(7_000);
      if (cloud.layer === 'low') expect(cloud.topM).toBeLessThan(3_600);
    }
  });

  it('anda com o vento de altitude sem saltos', () => {
    const a = cloudDriftAt(NOON);
    const b = cloudDriftAt(NOON + 1_000);
    const step = Math.hypot(b.x - a.x, b.z - a.z);
    expect(step).toBeCloseTo(CLOUD_FIELD.UPPER_WIND_MPS, 1);
    expect(cloudDriftAt(0)).toEqual({ x: 0, z: 0 });
  });

  it('cada nuvem nasce, cresce e some com o tempo', () => {
    const before = cloudsInRegion({ centerX: 0, centerZ: 0, timeMs: NOON, cover: COVER });
    const later = cloudsInRegion({
      centerX: 0,
      centerZ: 0,
      timeMs: NOON + 3 * 3_600_000,
      cover: COVER,
    });
    expect(later).not.toEqual(before);
  });

  it('com céu fechado guarda nuvens de todas as camadas e para todos os lados', () => {
    const full = { low: 1, mid: 1, high: 1 };
    const clouds = cloudsInRegion({ centerX: 0, centerZ: 0, timeMs: NOON, cover: full });
    const drift = cloudDriftAt(NOON);
    const layers = new Set(clouds.map((cloud) => cloud.layer));
    const north = clouds.filter((cloud) => cloud.frameZ > -drift.z).length;
    const south = clouds.length - north;
    expect(layers).toEqual(new Set(['low', 'mid', 'high']));
    expect(clouds.length).toBeLessThanOrEqual(CLOUD_FIELD.MAX_CLOUDS);
    expect(Math.min(north, south) / Math.max(north, south)).toBeGreaterThan(0.7);
  });

  it('só chove embaixo de nuvem baixa ou média e abaixo da base dela', () => {
    const rainy: WorldCloud = {
      frameX: 0,
      frameZ: 0,
      baseM: 1_500,
      topM: 2_800,
      radiusXM: 800,
      radiusZM: 600,
      layer: 'low',
      seed: 0.3,
      life: 1,
    };
    const cirrus: WorldCloud = { ...rainy, layer: 'high', baseM: 8_000, topM: 8_300 };
    expect(precipitationShareAt([rainy], 0, 0, 20)).toBe(1);
    expect(precipitationShareAt([rainy], 0, 0, 2_000)).toBe(0);
    expect(precipitationShareAt([rainy], 900, 0, 20)).toBe(0);
    expect(precipitationShareAt([rainy], 600, 0, 20)).toBeGreaterThan(0);
    expect(precipitationShareAt([rainy], 600, 0, 20)).toBeLessThan(1);
    expect(precipitationShareAt([cirrus], 0, 0, 20)).toBe(0);
    const thin: WorldCloud = { ...rainy, topM: 1_800 };
    expect(precipitationShareAt([thin], 0, 0, 20)).toBe(0);
  });

  it('carrega as nuvens grossas e crescidas, nunca as finas nem o cirro', () => {
    const base: WorldCloud = {
      frameX: 0,
      frameZ: 0,
      baseM: 1_500,
      topM: 2_900,
      radiusXM: 800,
      radiusZM: 600,
      layer: 'low',
      seed: 0.3,
      life: 1,
    };
    expect(cloudCharge(base)).toBe(1);
    expect(cloudCharge({ ...base, topM: 1_850 })).toBe(0);
    expect(cloudCharge({ ...base, life: 0.2 })).toBeLessThan(0.5);
    expect(cloudCharge({ ...base, layer: 'high' })).toBe(0);
  });

  it('faz as nuvens crescerem e se juntarem quando a cobertura sobe', () => {
    const area = (cover: number): number =>
      cloudsInRegion({
        centerX: 0,
        centerZ: 0,
        timeMs: NOON,
        cover: { low: cover, mid: 0, high: 0 },
        radiusM: 8_000,
      }).reduce((sum, cloud) => sum + cloud.radiusXM * cloud.radiusZM, 0);
    expect(area(0.9)).toBeGreaterThan(area(0.4) * 2.5);
  });
});
