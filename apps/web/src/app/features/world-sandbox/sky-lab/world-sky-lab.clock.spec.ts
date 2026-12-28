import { moonState, skySnapshotAt, worldSeasonAt } from '@covenant/shared';
import { describe, expect, it } from 'vitest';
import {
  atMoonQuarter,
  atSeason,
  atSunMoment,
  formatMinutes,
  localClockAt,
  withLocalDate,
  withLocalMinutes,
} from './world-sky-lab.clock';

const JOINVILLE = { latDeg: -26.3, lonDeg: -48.85 };
const NIGHT = Date.parse('2026-12-28T01:11:00Z');
const altitude = (at: number, earth = JOINVILLE) => skySnapshotAt(at, earth).sun.altitudeDeg;

describe('relógio do céu de teste', () => {
  it('na praça mostra a hora de Joinville e muda a hora sem trocar o dia', () => {
    const clock = localClockAt(NIGHT, JOINVILLE.lonDeg);
    expect(clock).toEqual({ minutes: 22 * 60 + 11, date: '2026-12-27' });
    const noon = withLocalMinutes(NIGHT, JOINVILLE.lonDeg, 720);
    expect(new Date(noon).toISOString()).toBe('2026-12-27T15:00:00.000Z');
    expect(localClockAt(noon, JOINVILLE.lonDeg).date).toBe('2026-12-27');
    expect(formatMinutes(65)).toBe('01:05');
  });

  it('troca a data na mesma hora e recusa data inválida', () => {
    const july = withLocalDate(NIGHT, JOINVILLE.lonDeg, '2026-07-15');
    expect(localClockAt(july ?? 0, JOINVILLE.lonDeg)).toEqual({
      minutes: 22 * 60 + 11,
      date: '2026-07-15',
    });
    expect(withLocalDate(NIGHT, 0, '')).toBeNull();
    expect(withLocalDate(NIGHT, 0, '0002-07-15')).toBeNull();
  });

  it('acha amanhecer, sol alto, pôr do sol e noite pelo sol do lugar', () => {
    const dawn = atSunMoment(NIGHT, JOINVILLE, 'dawn');
    const noon = atSunMoment(NIGHT, JOINVILLE, 'noon');
    const dusk = atSunMoment(NIGHT, JOINVILLE, 'dusk');
    expect(altitude(dawn)).toBeGreaterThan(1);
    expect(altitude(dawn)).toBeLessThan(5);
    expect(altitude(noon)).toBeGreaterThan(80);
    expect(altitude(dusk)).toBeLessThan(5);
    expect(dawn).toBeLessThan(noon);
    expect(noon).toBeLessThan(dusk);
    expect(altitude(atSunMoment(NIGHT, JOINVILLE, 'night'))).toBeLessThan(-18);
  });

  it('acha a fase da lua no dia mais perto, na mesma hora', () => {
    const full = atMoonQuarter(NIGHT, 'full');
    expect(moonState(full).illumination).toBeGreaterThan(0.97);
    expect(moonState(atMoonQuarter(NIGHT, 'new')).illumination).toBeLessThan(0.03);
    expect(moonState(atMoonQuarter(NIGHT, 'first-quarter')).waxing).toBe(true);
    expect(moonState(atMoonQuarter(NIGHT, 'last-quarter')).waxing).toBe(false);
    expect(Number.isInteger((full - NIGHT) / 86_400_000)).toBe(true);
  });

  it('põe cada estação no hemisfério do lugar', () => {
    for (const season of ['summer', 'autumn', 'winter', 'spring'] as const) {
      for (const latDeg of [JOINVILLE.latDeg, 45]) {
        const at = atSeason(NIGHT, { latDeg, lonDeg: 0 }, season);
        expect(worldSeasonAt(latDeg, at).temperate).toBe(season);
      }
    }
  });
});
