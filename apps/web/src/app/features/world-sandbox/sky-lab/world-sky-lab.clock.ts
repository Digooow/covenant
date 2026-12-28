import {
  type EarthCoordinates,
  type MoonPhaseName,
  type TemperateSeason,
  moonState,
  skySnapshotAt,
} from '@covenant/shared';

/**
 * Contas de hora e data do painel "Céu e clima". A hora mostrada é a do fuso do lugar onde o
 * jogador está (na praça, a mesma do relógio de Joinville), então meio-dia é sol alto ali.
 */
const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;
const MINUTES_PER_DAY = 1_440;
const DEG_PER_ZONE = 15;
const SYNODIC_MONTH_DAYS = 29.530588853;
const MOON_SEARCH_DAYS = 15;
const SUN_SCAN_MINUTES = 5;
/** Sol baixo e dourado, ainda acima do horizonte. */
const LOW_SUN_DEG = 3;
const NIGHT_MINUTES = 23 * 60;
const YEAR_RANGE = { MIN: 1950, MAX: 2100 } as const;

export interface SkyLocalClock {
  /** Minutos desde a meia-noite local (0 a 1439). */
  readonly minutes: number;
  /** Data local, `AAAA-MM-DD`. */
  readonly date: string;
}

export type SunMoment = 'dawn' | 'noon' | 'dusk' | 'night';
export type MoonQuarter = Extract<MoonPhaseName, 'new' | 'first-quarter' | 'full' | 'last-quarter'>;

const MOON_CYCLE_SHARE: Readonly<Record<MoonQuarter, number>> = {
  new: 0,
  'first-quarter': 0.25,
  full: 0.5,
  'last-quarter': 0.75,
};

/** Meio de cada estação no hemisfério sul (mês e dia); no norte vale a oposta. */
const SOUTH_SEASON_DATES: Readonly<Record<TemperateSeason, string>> = {
  summer: '02-05',
  autumn: '05-06',
  winter: '08-06',
  spring: '11-05',
};
const OPPOSITE_SEASON: Readonly<Record<TemperateSeason, TemperateSeason>> = {
  summer: 'winter',
  autumn: 'spring',
  winter: 'summer',
  spring: 'autumn',
};

function zoneOffsetMs(lonDeg: number): number {
  return Math.round(lonDeg / DEG_PER_ZONE) * MS_PER_HOUR;
}

function localDayStart(skyMs: number, lonDeg: number): number {
  const offset = zoneOffsetMs(lonDeg);
  return Math.floor((skyMs + offset) / MS_PER_DAY) * MS_PER_DAY - offset;
}

export function localClockAt(skyMs: number, lonDeg: number): SkyLocalClock {
  const start = localDayStart(skyMs, lonDeg);
  return {
    minutes: Math.floor((skyMs - start) / MS_PER_MINUTE),
    date: new Date(skyMs + zoneOffsetMs(lonDeg)).toISOString().slice(0, 10),
  };
}

/** Outra hora no mesmo dia local. */
export function withLocalMinutes(skyMs: number, lonDeg: number, minutes: number): number {
  const safe = Math.min(MINUTES_PER_DAY - 1, Math.max(0, minutes));
  return localDayStart(skyMs, lonDeg) + safe * MS_PER_MINUTE;
}

/** Outra data na mesma hora local; nulo para data inválida ou fora do que as contas cobrem. */
export function withLocalDate(skyMs: number, lonDeg: number, date: string): number | null {
  const midnight = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(midnight)) return null;
  const year = new Date(midnight).getUTCFullYear();
  if (year < YEAR_RANGE.MIN || year > YEAR_RANGE.MAX) return null;
  return midnight - zoneOffsetMs(lonDeg) + (skyMs - localDayStart(skyMs, lonDeg));
}

/** Amanhecer, sol mais alto, pôr do sol ou noite do mesmo dia, pelo sol de verdade do lugar. */
export function atSunMoment(skyMs: number, earth: EarthCoordinates, moment: SunMoment): number {
  if (moment === 'night') return withLocalMinutes(skyMs, earth.lonDeg, NIGHT_MINUTES);
  const slots = Array.from({ length: MINUTES_PER_DAY / SUN_SCAN_MINUTES }, (_, index) => {
    const at = withLocalMinutes(skyMs, earth.lonDeg, index * SUN_SCAN_MINUTES);
    return { at, altitude: skySnapshotAt(at, earth).sun.altitudeDeg };
  });
  const noon = slots.reduce((best, slot) => (slot.altitude > best.altitude ? slot : best), {
    at: skyMs,
    altitude: Number.NEGATIVE_INFINITY,
  });
  if (moment === 'noon') return noon.at;
  const side = slots.filter((slot) => (moment === 'dawn' ? slot.at < noon.at : slot.at > noon.at));
  const gap = (slot: { readonly altitude: number }) => Math.abs(slot.altitude - LOW_SUN_DEG);
  return side.reduce((best, slot) => (gap(slot) < gap(best) ? slot : best), noon).at;
}

/** Dia mais perto com a fase pedida, na mesma hora: o céu inteiro continua coerente. */
export function atMoonQuarter(skyMs: number, quarter: MoonQuarter): number {
  const target = MOON_CYCLE_SHARE[quarter];
  const miss = (at: number): number => {
    const gap = Math.abs(moonState(at).ageDays / SYNODIC_MONTH_DAYS - target);
    return Math.min(gap, 1 - gap);
  };
  const days = Array.from({ length: MOON_SEARCH_DAYS * 2 + 1 }, (_, i) => i - MOON_SEARCH_DAYS);
  return days
    .map((day) => skyMs + day * MS_PER_DAY)
    .reduce((best, at) => (miss(at) < miss(best) ? at : best), skyMs);
}

/** Meio da estação no mesmo ano, para o hemisfério do lugar, na mesma hora. */
export function atSeason(skyMs: number, earth: EarthCoordinates, season: TemperateSeason): number {
  const key = earth.latDeg < 0 ? season : OPPOSITE_SEASON[season];
  const year = localClockAt(skyMs, earth.lonDeg).date.slice(0, 4);
  return withLocalDate(skyMs, earth.lonDeg, `${year}-${SOUTH_SEASON_DATES[key]}`) ?? skyMs;
}

export function formatMinutes(minutes: number): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}
