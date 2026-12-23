import { describe, expect, it } from 'vitest';
import { CLOUD_FIELD, cloudDriftAt, cloudsInRegion } from './world-cloud-field';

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
});
