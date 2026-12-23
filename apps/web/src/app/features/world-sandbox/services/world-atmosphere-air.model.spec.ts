import { describe, expect, it } from 'vitest';
import {
  ATMOSPHERE_AIR,
  type AirVec3,
  airDensity,
  exposeSky,
  horizonDipRad,
  miePhase,
  raySphere,
  rayleighPhase,
  skyRadiance,
  transmittanceFrom,
} from './world-atmosphere-air.model';
import { PLANET_CURVATURE } from './world-curvature.model';

const ZENITH: AirVec3 = [0, 1, 0];
const NOON: AirVec3 = [0, 0.94, 0.34];

function luminance(c: AirVec3): number {
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

describe('atmosfera redonda (MEL-68)', () => {
  it('usa o mesmo planeta do chão curvo e o topo do ar acima do teto de voo', () => {
    expect(ATMOSPHERE_AIR.PLANET_RADIUS_M).toBe(PLANET_CURVATURE.RADIUS_M);
    expect(ATMOSPHERE_AIR.TOP_M).toBeGreaterThan(12_000);
  });

  it('afina o ar com a altura (Rayleigh mais devagar que a névoa fina)', () => {
    const low = airDensity(0);
    const high = airDensity(5_000);
    expect(low[0]).toBe(1);
    expect(high[0]).toBeLessThan(0.2);
    expect(high[1]).toBeLessThan(high[0]);
  });

  it('acha o horizonte do planeta abaixo da linha dos olhos quando sobe', () => {
    expect(horizonDipRad(686) * (180 / Math.PI)).toBeCloseTo(-8.66, 1);
    expect(horizonDipRad(12_000)).toBeLessThan(horizonDipRad(686));
  });

  it('cruza raios e esferas e corta a luz que bate no chão', () => {
    expect(raySphere([0, 10, 0], [0, -1, 0], 5)).toEqual([5, 15]);
    expect(raySphere([0, 10, 0], [1, 0, 0], 5)).toBeNull();
    const ground: AirVec3 = [0, ATMOSPHERE_AIR.PLANET_RADIUS_M + 2, 0];
    expect(transmittanceFrom(ground, [0, -1, 0])).toEqual([0, 0, 0]);
    const up = transmittanceFrom(ground, ZENITH);
    const low = transmittanceFrom(ground, [0.999, 0.04, 0]);
    expect(up[2]).toBeGreaterThan(low[2]);
    expect(up[0]).toBeGreaterThan(up[2]);
  });

  it('espalha mais para frente na névoa fina do que no ar limpo', () => {
    expect(miePhase(1)).toBeGreaterThan(miePhase(-1) * 50);
    expect(rayleighPhase(1)).toBeCloseTo(rayleighPhase(-1), 9);
  });

  it('pinta o céu de azul ao meio-dia e de laranja no pôr do sol', () => {
    const noon = exposeSky(skyRadiance(2, ZENITH, NOON));
    expect(noon[2]).toBeGreaterThan(noon[0]);
    const sunset: AirVec3 = [0, Math.sin(0.03), Math.cos(0.03)];
    const glow = exposeSky(skyRadiance(2, [0, 0.03, 0.999], sunset));
    expect(glow[0]).toBeGreaterThan(glow[2]);
  });

  it('escurece o céu com a altitude por causa do ar rarefeito', () => {
    const ground = luminance(exposeSky(skyRadiance(2, ZENITH, NOON)));
    const flight = luminance(exposeSky(skyRadiance(5_000, ZENITH, NOON)));
    const ceiling = luminance(exposeSky(skyRadiance(12_000, ZENITH, NOON)));
    expect(flight).toBeLessThan(ground);
    expect(ceiling).toBeLessThan(flight);
    expect(ceiling).toBeLessThan(0.15);
  });

  it('mostra o chão do planeta, não o céu, abaixo da curva', () => {
    const below = skyRadiance(5_000, [0, -0.9, 0.43], NOON);
    const above = skyRadiance(5_000, [0, 0.2, 0.98], NOON);
    expect(below[1]).toBeGreaterThan(0);
    expect(below[2] / below[1]).not.toBeCloseTo(above[2] / above[1], 2);
  });
});
