import {
  DEFAULT_WORLD_MAP_ID,
  WORLD_WEATHER_CONDITIONS,
  type WorldWeatherClimate,
  getWorldMapLayout,
  worldPointForEarth,
} from '@covenant/shared';
import { describe, expect, it } from 'vitest';
import type { SkyLabState } from '../../../core/engine-ports/world-sky-lab.port';
import { REAL_SKY, followSkyLab, skyLabFromDebug, skyLabPreset } from './world-sky-lab.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const climate: WorldWeatherClimate = {
  rain30dMm: 200,
  freezingStreakDays: 0,
  days: 30,
  observedAt: '2026-12-27T00:00:00Z',
};

describe('céu de teste', () => {
  it('tem um clima pronto para cada condição do jogo', () => {
    for (const condition of WORLD_WEATHER_CONDITIONS) {
      expect(skyLabPreset(condition).condition).toBe(condition);
    }
    expect(skyLabPreset('fog').visibilityM).toBeLessThan(800);
    expect(skyLabPreset('thunderstorm').precipitationMmH).toBeGreaterThan(8);
    expect(skyLabPreset('clear').cloudLow).toBeCloseTo(0.18, 4);
  });

  it('começa pelos atalhos da URL', () => {
    const debug = { clockOffsetMs: 5, condition: 'rain', hideSky: false } as const;
    expect(skyLabFromDebug(debug)).toEqual({
      ...REAL_SKY,
      clockOffsetMs: 5,
      weather: skyLabPreset('rain'),
    });
    expect(skyLabFromDebug({ ...debug, condition: null }).weather).toBeNull();
  });

  it('avisa a mudança uma vez e só acelera os eventos depois que o painel mexeu', () => {
    let state: SkyLabState = REAL_SKY;
    const lab = followSkyLab(layout, { read: () => state });
    expect(lab.changed()).toBe(true);
    expect(lab.changed()).toBe(false);
    expect(lab.eventDtSec(0.1)).toBeCloseTo(0.1, 9);
    state = { ...REAL_SKY, frozenWater: true };
    expect(lab.changed()).toBe(true);
    expect(lab.state().frozenWater).toBe(true);
    expect(lab.eventDtSec(0.1)).toBeGreaterThan(1);
  });

  it('põe o tornado de teste no ponto pedido e deixa os alertas reais sem ele', () => {
    let state: SkyLabState = REAL_SKY;
    const lab = followSkyLab(layout, { read: () => state });
    lab.changed();
    expect(lab.alerts([])).toEqual([]);
    state = { ...REAL_SKY, tornadoAt: { x: 900, z: -1_200 } };
    lab.changed();
    const [alert] = lab.alerts([]);
    expect(alert?.kind).toBe('tornado');
    const point = alert && worldPointForEarth(layout, alert);
    expect(point?.x).toBeCloseTo(900, 3);
    expect(point?.z).toBeCloseTo(-1_200, 3);
  });

  it('ignora a chuva e o frio reais quando a data de teste está longe de hoje', () => {
    let state: SkyLabState = { ...REAL_SKY, clockOffsetMs: 3_600_000 };
    const lab = followSkyLab(layout, { read: () => state });
    lab.changed();
    expect(lab.climate(climate)).toBe(climate);
    state = { ...REAL_SKY, clockOffsetMs: -200 * 86_400_000 };
    lab.changed();
    expect(lab.climate(climate)).toBeNull();
  });
});
