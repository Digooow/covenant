import { describe, expect, it } from 'vitest';
import {
  equatorialToHorizontal,
  greenwichSiderealDeg,
  julianDay,
  moonPhaseName,
  moonState,
  skySnapshotAt,
  sunEquatorial,
} from './sky-ephemeris';

const JOINVILLE = { latDeg: -26.3, lonDeg: -48.85 };

describe('sky-ephemeris', () => {
  it('converte o instante em dia juliano', () => {
    expect(julianDay(Date.parse('2000-01-01T12:00:00Z'))).toBeCloseTo(2_451_545, 9);
  });

  it('põe o sol quase a pino em Joinville no solstício de dezembro', () => {
    const noon = skySnapshotAt(Date.parse('2026-12-21T15:13:00Z'), JOINVILLE);
    expect(noon.sun.altitudeDeg).toBeGreaterThan(86);
    expect(noon.sun.altitudeDeg).toBeLessThan(88.5);
    expect(sunEquatorial(Date.parse('2026-12-21T15:00:00Z')).decDeg).toBeCloseTo(-23.44, 1);
  });

  it('nasce o sol a leste-sudeste perto das 8h30 UTC no solstício', () => {
    const dawn = skySnapshotAt(Date.parse('2026-12-21T08:30:00Z'), JOINVILLE);
    expect(Math.abs(dawn.sun.altitudeDeg)).toBeLessThan(3);
    expect(dawn.sun.azimuthDeg).toBeGreaterThan(105);
    expect(dawn.sun.azimuthDeg).toBeLessThan(125);
  });

  it('acerta as fases reais da lua', () => {
    const full = moonState(Date.parse('2026-12-24T01:28:00Z'));
    expect(full.illumination).toBeGreaterThan(0.97);
    expect(moonPhaseName(full)).toBe('full');
    const fresh = moonState(Date.parse('2026-12-09T00:00:00Z'));
    expect(fresh.illumination).toBeLessThan(0.03);
    expect(moonPhaseName(fresh)).toBe('new');
    expect(moonState(Date.parse('2027-01-18T00:00:00Z')).waxing).toBe(true);
  });

  it('mantém a polar na altura da latitude', () => {
    const polaris = equatorialToHorizontal(
      { raDeg: 37.95, decDeg: 89.26 },
      { latDeg: 40, lonDeg: 0 },
      Date.parse('2026-06-01T00:00:00Z'),
    );
    expect(Math.abs(polaris.altitudeDeg - 40)).toBeLessThan(1);
    expect(Math.hypot(polaris.x, polaris.y, polaris.z)).toBeCloseTo(1, 9);
  });

  it('gira o tempo sideral um pouco mais rápido que o sol', () => {
    const t = Date.parse('2026-12-21T00:00:00Z');
    const next = greenwichSiderealDeg(t + 86_400_000);
    const delta = (next - greenwichSiderealDeg(t) + 360) % 360;
    expect(delta).toBeCloseTo(0.9856, 3);
  });
});
