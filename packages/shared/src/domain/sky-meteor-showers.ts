/**
 * Principais chuvas de meteoros anuais (MEL-62, ceu-e-clima-real.md §3), pelas datas médias do
 * calendário da IMO. Cada linha: id, mês e dia do pico, dias antes e depois do pico em que a
 * chuva está ativa, taxa horária zenital no pico e radiante (ascensão reta e declinação).
 */
export type MeteorShowerId =
  | 'quadrantids'
  | 'lyrids'
  | 'eta-aquariids'
  | 'delta-aquariids'
  | 'perseids'
  | 'orionids'
  | 'leonids'
  | 'geminids';

export interface MeteorShower {
  readonly id: MeteorShowerId;
  readonly peakMonth: number;
  readonly peakDay: number;
  readonly daysBefore: number;
  readonly daysAfter: number;
  readonly zenithalHourlyRate: number;
  readonly radiantRaDeg: number;
  readonly radiantDecDeg: number;
}

type ShowerRow = readonly [MeteorShowerId, number, number, number, number, number, number, number];

const SHOWER_ROWS: readonly ShowerRow[] = [
  ['quadrantids', 1, 4, 7, 8, 110, 230, 49],
  ['lyrids', 4, 22, 8, 8, 18, 271, 34],
  ['eta-aquariids', 5, 6, 17, 22, 50, 338, -1],
  ['delta-aquariids', 7, 30, 18, 24, 25, 340, -16],
  ['perseids', 8, 12, 26, 12, 100, 48, 58],
  ['orionids', 10, 21, 19, 17, 20, 95, 16],
  ['leonids', 11, 17, 11, 13, 15, 152, 22],
  ['geminids', 12, 14, 10, 6, 150, 112, 33],
];

export const METEOR_SHOWERS: readonly MeteorShower[] = SHOWER_ROWS.map(
  ([id, peakMonth, peakDay, daysBefore, daysAfter, rate, ra, dec]) => ({
    id,
    peakMonth,
    peakDay,
    daysBefore,
    daysAfter,
    zenithalHourlyRate: rate,
    radiantRaDeg: ra,
    radiantDecDeg: dec,
  }),
);

const MS_PER_DAY = 86_400_000;
const YEAR_SHIFTS = [-1, 0, 1] as const;

export interface ActiveMeteorShower {
  readonly shower: MeteorShower;
  /** Meteoros por hora no momento (taxa no pico vezes a queda até as pontas da janela). */
  readonly hourlyRate: number;
  readonly daysFromPeak: number;
}

function daysFromPeak(shower: MeteorShower, utcMs: number): number {
  const year = new Date(utcMs).getUTCFullYear();
  const offsets = YEAR_SHIFTS.map(
    (shift) => (utcMs - Date.UTC(year + shift, shower.peakMonth - 1, shower.peakDay)) / MS_PER_DAY,
  );
  return offsets.reduce(
    (best, value) => (Math.abs(value) < Math.abs(best) ? value : best),
    Number.POSITIVE_INFINITY,
  );
}

/** Chuvas ativas no instante, com a taxa do momento (zero fora da janela). */
export function activeMeteorShowers(utcMs: number): readonly ActiveMeteorShower[] {
  return METEOR_SHOWERS.flatMap((shower) => {
    const fromPeak = daysFromPeak(shower, utcMs);
    const span = fromPeak < 0 ? shower.daysBefore : shower.daysAfter;
    const share = 1 - Math.abs(fromPeak) / span;
    if (share <= 0) return [];
    return [
      { shower, hourlyRate: shower.zenithalHourlyRate * share * share, daysFromPeak: fromPeak },
    ];
  });
}
