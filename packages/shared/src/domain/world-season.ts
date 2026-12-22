import { sunEclipticLongitude } from './sky-ephemeris';

/**
 * Estações reais de cada ponto do mapa (`docs/design-de-jogo/estacoes-e-duracao-real.md`).
 * O mundo continua fictício; a latitude mapeada escolhe apenas o calendário.
 */
export const WORLD_SEASON = {
  TROPIC_LAT_DEG: 23.44,
  BLEND_MIN_LAT_DEG: 20,
  BLEND_MAX_LAT_DEG: 27,
  TRANSITION_DAYS: 14,
  WET_RAIN_MM: 100,
  DRY_RAIN_MM: 60,
  GROUND_SNOW_FREEZING_DAYS: 3,
} as const;

export const TEMPERATE_SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type TemperateSeason = (typeof TEMPERATE_SEASONS)[number];
/** Peso de cada estação na cor das plantas (soma 1). */
export type SeasonWeights = Readonly<Record<TemperateSeason, number>>;
export type TropicalSeason = 'wet' | 'dry';
export type SeasonHemisphere = 'north' | 'south';

export interface WorldSeason {
  readonly hemisphere: SeasonHemisphere;
  readonly temperate: TemperateSeason;
  /** Avanço dentro da estação atual, de `0` (início) a `1` (fim). */
  readonly progress: number;
  readonly tropical: TropicalSeason;
  /** Peso da estação tropical: `1` até 20°, `0` a partir de 27°, linear entre. */
  readonly tropicalWeight: number;
  /** Mistura final para a cor das plantas: troca de ~2 semanas e faixa tropical. */
  readonly colorWeights: SeasonWeights;
}

const NORTH_SEASON_ORDER: readonly TemperateSeason[] = TEMPERATE_SEASONS;
const QUADRANT_DEG = 90;
const FULL_CIRCLE_DEG = 360;
const MAX_LAT_DEG = 90;
const SOUTH_OFFSET_QUADRANTS = 2;
const DAYS_PER_YEAR = 365.2422;
const SUN_DEG_PER_DAY = FULL_CIRCLE_DEG / DAYS_PER_YEAR;
const HALF = 0.5;
/** Nos trópicos, a estação chuvosa pinta como verão e a seca como inverno (campo seco). */
const TROPICAL_COLOR: Readonly<Record<TropicalSeason, TemperateSeason>> = {
  wet: 'summer',
  dry: 'winter',
};

function emptyWeights(): Record<TemperateSeason, number> {
  return { spring: 0, summer: 0, autumn: 0, winter: 0 };
}

function seasonAtIndex(index: number): TemperateSeason {
  const count = NORTH_SEASON_ORDER.length;
  return NORTH_SEASON_ORDER[((index % count) + count) % count] ?? 'spring';
}

/**
 * Pesos da troca de estação: metade das 2 semanas no fim de uma, metade no começo da outra.
 * Fora dessa janela, a estação atual pesa 1. `index` segue a ordem de `TEMPERATE_SEASONS`.
 */
export function seasonTransitionWeights(index: number, progress: number): SeasonWeights {
  const weights = emptyWeights();
  const halfWindow = (WORLD_SEASON.TRANSITION_DAYS * HALF * SUN_DEG_PER_DAY) / QUADRANT_DEG;
  const current = seasonAtIndex(index);
  const remaining = 1 - progress;
  if (progress < halfWindow) {
    weights[current] = HALF + (HALF * progress) / halfWindow;
    weights[seasonAtIndex(index - 1)] = 1 - weights[current];
  } else if (remaining < halfWindow) {
    weights[current] = HALF + (HALF * remaining) / halfWindow;
    weights[seasonAtIndex(index + 1)] = 1 - weights[current];
  } else {
    weights[current] = 1;
  }
  return weights;
}

function mixColorWeights(
  temperate: SeasonWeights,
  tropical: TropicalSeason,
  tropicalWeight: number,
): SeasonWeights {
  const weights = emptyWeights();
  for (const season of TEMPERATE_SEASONS) {
    weights[season] = temperate[season] * (1 - tropicalWeight);
  }
  weights[TROPICAL_COLOR[tropical]] += tropicalWeight;
  return weights;
}

/** Neve no chão só com neve real caindo ou vários dias seguidos abaixo de 0 °C (§2). */
export function groundSnowFromClimate(
  freezingStreakDays: number | null | undefined,
  snowingNow: boolean,
): boolean {
  if (snowingNow) return true;
  return (freezingStreakDays ?? 0) >= WORLD_SEASON.GROUND_SNOW_FREEZING_DAYS;
}

function clampLatitude(latDeg: number): number {
  return Math.max(-MAX_LAT_DEG, Math.min(MAX_LAT_DEG, latDeg));
}

function normalizeEclipticDeg(lonDeg: number): number {
  return ((lonDeg % FULL_CIRCLE_DEG) + FULL_CIRCLE_DEG) % FULL_CIRCLE_DEG;
}

function resolveTropicalWeight(absLatDeg: number): number {
  if (absLatDeg <= WORLD_SEASON.BLEND_MIN_LAT_DEG) {
    return 1;
  }
  if (absLatDeg >= WORLD_SEASON.BLEND_MAX_LAT_DEG) {
    return 0;
  }
  const span = WORLD_SEASON.BLEND_MAX_LAT_DEG - WORLD_SEASON.BLEND_MIN_LAT_DEG;
  return (WORLD_SEASON.BLEND_MAX_LAT_DEG - absLatDeg) / span;
}

function resolveTropicalSeason(
  temperate: TemperateSeason,
  rain30dMm?: number,
  previousTropical?: TropicalSeason,
): TropicalSeason {
  const calendarSeason: TropicalSeason =
    temperate === 'spring' || temperate === 'summer' ? 'wet' : 'dry';
  if (rain30dMm === undefined || !Number.isFinite(rain30dMm) || rain30dMm < 0) {
    return calendarSeason;
  }
  if (rain30dMm >= WORLD_SEASON.WET_RAIN_MM) {
    return 'wet';
  }
  if (rain30dMm < WORLD_SEASON.DRY_RAIN_MM) {
    return 'dry';
  }
  return previousTropical ?? calendarSeason;
}

/**
 * Calcula a estação real (astronômica e tropical) para uma latitude mapeada e
 * instante UTC. Fora dos trópicos valem 4 estações; nos trópicos, chuva
 * acumulada em 30 dias com histerese (ou primavera/verão = chuvosa sem histórico).
 */
export function worldSeasonAt(
  latDeg: number,
  utcMs: number,
  rain30dMm?: number,
  previousTropical?: TropicalSeason,
): WorldSeason {
  if (!Number.isFinite(latDeg) || !Number.isFinite(utcMs)) {
    throw new RangeError('latDeg e utcMs precisam ser números finitos.');
  }
  const clampedLat = clampLatitude(latDeg);
  const hemisphere: SeasonHemisphere = clampedLat < 0 ? 'south' : 'north';
  const sunLon = normalizeEclipticDeg(sunEclipticLongitude(utcMs));
  const northIndex = Math.floor(sunLon / QUADRANT_DEG);
  const index =
    hemisphere === 'south'
      ? (northIndex + SOUTH_OFFSET_QUADRANTS) % NORTH_SEASON_ORDER.length
      : northIndex;
  const temperate = NORTH_SEASON_ORDER[index] ?? 'spring';
  const progress = (sunLon % QUADRANT_DEG) / QUADRANT_DEG;
  const tropical = resolveTropicalSeason(temperate, rain30dMm, previousTropical);
  const tropicalWeight = resolveTropicalWeight(Math.abs(clampedLat));

  return {
    hemisphere,
    temperate,
    progress,
    tropical,
    tropicalWeight,
    colorWeights: mixColorWeights(
      seasonTransitionWeights(index, progress),
      tropical,
      tropicalWeight,
    ),
  };
}
