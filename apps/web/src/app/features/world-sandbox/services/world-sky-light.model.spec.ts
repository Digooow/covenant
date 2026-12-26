import { describe, expect, it } from 'vitest';
import type { SkyHorizontal } from '@covenant/shared';
import { SKY_LIGHT, skyLightState } from './world-sky-light.model';

function at(altitudeDeg: number, azimuthDeg = 90): SkyHorizontal {
  const alt = (altitudeDeg * Math.PI) / 180;
  const az = (azimuthDeg * Math.PI) / 180;
  return {
    altitudeDeg,
    azimuthDeg,
    x: Math.cos(alt) * Math.sin(az),
    y: Math.sin(alt),
    z: Math.cos(alt) * Math.cos(az),
  };
}

const CLEAR = { cloudLow: 0, cloudMid: 0 };

describe('skyLightState', () => {
  it('dá dia cheio com o sol alto, luz vinda do sol e sem estrelas', () => {
    const light = skyLightState(at(60), at(-30), 0.5, CLEAR);
    expect(light.day).toBe(1);
    expect(light.keyIntensity).toBeCloseTo(SKY_LIGHT.KEY_INTENSITY, 6);
    expect(light.lightDir[1]).toBeLessThan(0);
    expect(light.starVisibility).toBe(0);
    expect(light.skyTint).toEqual([1, 1, 1]);
  });

  it('usa a lua à noite e escurece o tint até o piso', () => {
    const light = skyLightState(at(-40), at(50, 180), 1, CLEAR);
    expect(light.day).toBe(0);
    expect(light.starVisibility).toBe(1);
    expect(light.lightDir[2]).toBeGreaterThan(0);
    expect(light.keyIntensity).toBeGreaterThan(0);
    expect(Math.max(...light.skyTint)).toBeLessThan(0.5);
  });

  it('sem lua, a noite fica no piso de luz e a luz direcional apaga', () => {
    const light = skyLightState(at(-40), at(-20), 0, CLEAR);
    expect(light.keyIntensity).toBe(0);
    expect(light.skyTint[2]).toBeCloseTo(0.95 * SKY_LIGHT.NIGHT_FLOOR, 6);
  });

  it('nuvens apagam o sol e escondem as estrelas', () => {
    const clear = skyLightState(at(45), at(-10), 0, CLEAR);
    const cloudy = skyLightState(at(45), at(-10), 0, { cloudLow: 1, cloudMid: 0.5 });
    expect(cloudy.keyIntensity).toBeLessThan(clear.keyIntensity * 0.3);
    const night = skyLightState(at(-40), at(-10), 0, { cloudLow: 1, cloudMid: 0 });
    expect(night.starVisibility).toBe(0);
  });

  it('esquenta a luz no pôr do sol', () => {
    const golden = skyLightState(at(3, 270), at(-10), 0, CLEAR);
    expect(golden.keyColor[2]).toBeLessThan(0.6);
  });

  it('mantém o sol dourado no meio da manhã e a sombra azulada', () => {
    const morning = skyLightState(at(16, 90), at(-10), 0, CLEAR);
    expect(morning.keyColor[2]).toBeLessThan(0.7);
    expect(morning.fillColor[2]).toBeGreaterThan(morning.fillColor[0]);
    const noon = skyLightState(at(60), at(-10), 0, CLEAR);
    expect(noon.keyIntensity).toBeGreaterThan(noon.fillIntensity);
  });

  it('não deixa a noite sem lua mais escura que um terço do céu de dia', () => {
    const night = skyLightState(at(-40), at(-20), 0, CLEAR);
    const noon = skyLightState(at(60), at(-20), 0, CLEAR);
    expect(night.fillIntensity).toBeGreaterThan(noon.fillIntensity * 0.7);
  });

  it('acende na água o brilho do sol inteiro e o da lua só com a força do luar', () => {
    const noon = skyLightState(at(60), at(-20), 0, CLEAR);
    expect(noon.glintColor).toEqual([1, 1, 1]);
    const moonNight = skyLightState(at(-40), at(40), 1, CLEAR);
    expect(Math.max(...moonNight.glintColor)).toBeLessThan(0.75);
    expect(moonNight.glintColor[2]).toBeGreaterThan(moonNight.glintColor[0]);
    const dark = skyLightState(at(-40), at(-20), 1, CLEAR);
    expect(dark.glintColor).toEqual([0, 0, 0]);
  });

  it('tira parte da luz das estrelas quando o céu fecha', () => {
    const clear = skyLightState(at(-40), at(-20), 0, CLEAR);
    const overcast = skyLightState(at(-40), at(-20), 0, { cloudLow: 1, cloudMid: 0 });
    expect(Math.max(...overcast.skyTint)).toBeLessThan(Math.max(...clear.skyTint));
    expect(Math.max(...overcast.skyTint)).toBeGreaterThan(0);
  });
});
