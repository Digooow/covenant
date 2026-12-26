import { describe, expect, it } from 'vitest';
import { MILKY_WAY, galacticToEquatorial, milkyWayStars } from './sky-milky-way';

describe('sky-milky-way', () => {
  it('põe o centro da galáxia em Sagitário', () => {
    const center = galacticToEquatorial(0, 0);
    expect(center.raDeg).toBeCloseTo(266.4, 1);
    expect(center.decDeg).toBeCloseTo(-28.94, 1);
  });

  it('acha o polo norte galáctico na Cabeleira de Berenice', () => {
    const pole = galacticToEquatorial(0, 90);
    expect(pole.raDeg).toBeCloseTo(MILKY_WAY.POLE_RA_DEG, 3);
    expect(pole.decDeg).toBeCloseTo(MILKY_WAY.POLE_DEC_DEG, 3);
  });

  it('gera sempre as mesmas estrelas fracas', () => {
    const first = milkyWayStars(200);
    expect(first).toHaveLength(200);
    expect(milkyWayStars(200)).toEqual(first);
    for (const star of first) {
      expect(star.magnitude).toBeGreaterThanOrEqual(MILKY_WAY.BRIGHTEST_MAG);
      expect(star.magnitude).toBeLessThanOrEqual(MILKY_WAY.FAINTEST_MAG);
      expect(star.decDeg).toBeGreaterThanOrEqual(-90);
      expect(star.decDeg).toBeLessThanOrEqual(90);
    }
  });

  it('junta a maioria das estrelas perto do plano da galáxia', () => {
    const stars = milkyWayStars(4_000);
    const poleRa = (MILKY_WAY.POLE_RA_DEG * Math.PI) / 180;
    const poleDec = (MILKY_WAY.POLE_DEC_DEG * Math.PI) / 180;
    const nearPlane = stars.filter((star) => {
      const ra = (star.raDeg * Math.PI) / 180;
      const dec = (star.decDeg * Math.PI) / 180;
      const sinB =
        Math.sin(dec) * Math.sin(poleDec) +
        Math.cos(dec) * Math.cos(poleDec) * Math.cos(ra - poleRa);
      return Math.abs(Math.asin(sinB)) < (20 * Math.PI) / 180;
    });
    expect(nearPlane.length / stars.length).toBeGreaterThan(0.6);
  });

  it('não gera nada para quantidade zero ou negativa', () => {
    expect(milkyWayStars(0)).toEqual([]);
    expect(milkyWayStars(-3)).toEqual([]);
  });
});
