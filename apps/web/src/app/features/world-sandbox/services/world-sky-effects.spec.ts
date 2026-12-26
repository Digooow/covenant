import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import {
  DEFAULT_WORLD_MAP_ID,
  type WorldWeatherAlert,
  getWorldMapLayout,
  worldPointForEarth,
} from '@covenant/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PRECIPITATION,
  precipitationAmount,
  precipitationVertexData,
} from './world-precipitation.view';
import { SKY_EFFECTS, createWorldSkyEffects, fogDensityForVisibility } from './world-sky-effects';
import { WEATHER_FOG } from './world-weather-fog.model';
import type { SkyLightState } from './world-sky-light.model';
import type { SkyWeatherTarget } from './world-sky-weather.state';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

const LIGHT = {
  day: 1,
  lightDir: [0, -1, 0],
  keyIntensity: 0.8,
  keyColor: [1, 1, 1],
  fillIntensity: 0.8,
  fillColor: [1, 1, 1],
  groundColor: [0.5, 0.5, 0.5],
  skyTint: [1, 1, 1],
  starVisibility: 0,
  glintColor: [1, 1, 1],
} as const satisfies SkyLightState;

function target(overrides: Partial<SkyWeatherTarget> = {}): SkyWeatherTarget {
  return {
    condition: 'rain',
    cloudLow: 1,
    cloudMid: 1,
    cloudHigh: 0.5,
    precipitationMmH: 4,
    snowfallCmH: 0,
    visibilityM: 24_000,
    wind: { dirX: 1, dirZ: 0, speedMps: 5 },
    flash: 0,
    ...overrides,
  };
}

describe('efeitos do clima real', () => {
  const disposables: (() => void)[] = [];
  afterEach(() => {
    while (disposables.length > 0) disposables.pop()?.();
  });

  function setup() {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    scene.activeCamera = new ArcRotateCamera('cam', 0, 1, 10, Vector3.Zero(), scene);
    const hemi = new HemisphericLight('world-hemi', new Vector3(0, 1, 0), scene);
    disposables.push(() => {
      scene.dispose();
      engine.dispose();
    });
    return { scene, hemi, effects: createWorldSkyEffects(scene, 'balanced', layout) };
  }

  it('mede a quantidade de chuva e neve pela intensidade real', () => {
    expect(precipitationAmount('RAIN', 0)).toBe(0);
    expect(precipitationAmount('RAIN', 0.1)).toBe(PRECIPITATION.MIN_AMOUNT);
    expect(precipitationAmount('RAIN', 4)).toBeCloseTo(0.5, 6);
    expect(precipitationAmount('SNOW', 5)).toBe(1);
  });

  it('gera gotas determinísticas em quads', () => {
    const data = precipitationVertexData(3);
    expect(data.positions).toHaveLength(36);
    expect(data.indices).toHaveLength(18);
    expect(precipitationVertexData(3).positions).toEqual(data.positions);
  });

  it('só põe neblina com visibilidade real baixa', () => {
    expect(fogDensityForVisibility(24_000)).toBe(0);
    expect(fogDensityForVisibility(400)).toBeCloseTo(-Math.log(WEATHER_FOG.CONTRAST) / 400, 9);
  });

  it('liga a chuva, a neblina e o clarão do relâmpago', () => {
    const { scene, hemi, effects } = setup();
    effects.update({
      target: target({ visibilityM: 500, flash: 1 }),
      alerts: [],
      light: LIGHT,
      eye: Vector3.Zero(),
      nowMs: 0,
      dtSec: 0.016,
    });
    expect(scene.getMeshByName('world-rain')?.isVisible).toBe(true);
    expect(scene.getMeshByName('world-snow')?.isVisible).toBe(false);
    expect(effects.weather().density).toBeCloseTo(fogDensityForVisibility(500), 9);
    expect(hemi.intensity).toBeCloseTo(LIGHT.fillIntensity + SKY_EFFECTS.FLASH_FILL, 6);
  });

  it('fora de uma nuvem que chove não cai chuva, mesmo com chuva na previsão (MEL-71)', () => {
    const { scene, effects } = setup();
    effects.update({
      target: target(),
      alerts: [],
      light: LIGHT,
      eye: Vector3.Zero(),
      nowMs: 0,
      dtSec: 0.016,
      precipitationShare: 0,
    });
    expect(scene.getMeshByName('world-rain')?.isVisible).toBe(false);
  });

  it('com tempo limpo não põe neblina do clima e deixa a névoa padrão desligada (MEL-69)', () => {
    const { scene, effects } = setup();
    effects.update({
      target: target(),
      alerts: [],
      light: LIGHT,
      eye: Vector3.Zero(),
      nowMs: 0,
      dtSec: 0.016,
    });
    expect(effects.weather().density).toBe(0);
    expect(effects.weather().color[0]).toBeGreaterThan(0.5);
    expect(scene.fogMode).toBe(Scene.FOGMODE_NONE);
  });

  it('mostra o funil de tornado no ponto mapeado do alerta e o apaga quando o alerta sai', () => {
    const { scene, effects } = setup();
    const alert: WorldWeatherAlert = {
      kind: 'tornado',
      latDeg: -25,
      lonDeg: -48,
      radiusKm: 10,
      expiresAt: '2026-12-22T02:00:00.000Z',
      headline: 'teste',
    };
    const frame = {
      target: target(),
      light: LIGHT,
      eye: Vector3.Zero(),
      sunSin: 0.8,
      nowMs: 0,
      dtSec: 1,
    };
    effects.update({ ...frame, alerts: [alert] });
    const funnel = scene.getMeshByName('world-tornado-0');
    expect(funnel?.isVisible).toBe(true);
    const mapped = worldPointForEarth(layout, alert);
    expect(funnel?.position.x).toBeCloseTo(mapped.x, 3);
    expect(funnel?.position.z).toBeCloseTo(mapped.z, 3);
    for (let s = 0; s < 70; s += 1) effects.update({ ...frame, alerts: [] });
    expect(funnel?.isVisible).toBe(false);
  });
});
