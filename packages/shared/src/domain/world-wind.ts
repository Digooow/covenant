import { type WorldBiome } from './world-biome-field';
import { fade, latticeValue } from './world-periodic-noise';

/** Vento global do mundo (MEL-57, docs/design-de-jogo/vento.md). Só visual no MVP. */
export const WORLD_WIND = {
  BASE_SPEED_MPS: 4,
  DIRECTION_PERIOD_S: 600,
  DIRECTION_SWING_RAD: 0.6,
  STRENGTH_PERIOD_S: 120,
  STRENGTH_SWING: 0.35,
  CALM_SEGMENT_S: 300,
  CALM_SHARE: 0.2,
  CALM_BLEND_S: 20,
  HALF_RESPONSE_MPS: 6,
  GUST_SIZE_M: 24,
  GUST_GAIN: 0.8,
  GUST_FRONT_SHARE: 0.8,
} as const;

/** Fator de vento por bioma (docs/design-de-jogo/vento.md §3). */
export const BIOME_WIND_FACTOR: Readonly<Record<WorldBiome, number>> = {
  campo: 1,
  campoFlorido: 1,
  planicie: 1,
  capimAlto: 1,
  bosque: 0.7,
  floresta: 0.35,
  pantano: 0.5,
  deserto: 1.2,
  pedreira: 1.1,
  vulcanico: 1.1,
};

/** Constantes de altura, copa, praça e balanço de tronco (docs/design-de-jogo/vento.md §3–§4). */
export const WORLD_WIND_HEIGHT = {
  CANOPY_FACTOR: 1,
  PLAZA_FACTOR: 0.8,
  ALTITUDE_START_M: 40,
  ALTITUDE_FULL_M: 220,
  ALTITUDE_BONUS_MAX: 0.8,
  MAX_FACTOR: 1.8,
  TREE_BASE_FREQ_HZ: 0.25,
  TREE_REF_HEIGHT_M: 10,
  TREE_SWAY_SHARE: 0.015,
} as const;

export interface WorldWindState {
  readonly dirX: number;
  readonly dirZ: number;
  readonly speedMps: number;
}

const WIND_SALT = { HEADING: 0x4ead, DIRECTION: 0x5157, STRENGTH: 0x7a11, CALM: 0xca1d } as const;

function smoothNoise1(t: number, salt: number): number {
  const i = Math.floor(t);
  const a = latticeValue(i, 0, salt);
  return (a + (latticeValue(i + 1, 0, salt) - a) * fade(t - i)) * 2 - 1;
}

/** 1 com vento, 0 em calmaria: cada trecho de 5 min tem 20% de chance de ser calmo. */
export function windCalmFactor(seed: number, tSec: number): number {
  const segment = Math.floor(tSec / WORLD_WIND.CALM_SEGMENT_S);
  const blows = (k: number): number =>
    latticeValue(k, seed, WIND_SALT.CALM) < WORLD_WIND.CALM_SHARE ? 0 : 1;
  const into = tSec - segment * WORLD_WIND.CALM_SEGMENT_S;
  const before = blows(segment - 1);
  return before + (blows(segment) - before) * fade(Math.min(1, into / WORLD_WIND.CALM_BLEND_S));
}

/** Direção e força do vento no instante `tSec` (relógio em segundos), iguais em todo cliente. */
export function windBaseAt(seed: number, tSec: number): WorldWindState {
  const swing = smoothNoise1(tSec / WORLD_WIND.DIRECTION_PERIOD_S, seed ^ WIND_SALT.DIRECTION);
  const heading =
    latticeValue(seed, 0, WIND_SALT.HEADING) * Math.PI * 2 + WORLD_WIND.DIRECTION_SWING_RAD * swing;
  const pulse = smoothNoise1(tSec / WORLD_WIND.STRENGTH_PERIOD_S, seed ^ WIND_SALT.STRENGTH);
  const strength = Math.max(0, 1 + WORLD_WIND.STRENGTH_SWING * pulse);
  return {
    dirX: Math.cos(heading),
    dirZ: Math.sin(heading),
    speedMps: WORLD_WIND.BASE_SPEED_MPS * strength * windCalmFactor(seed, tSec),
  };
}

/** Resposta suave `f(w) = w / (w + 6)`: cresce rápido na brisa e satura no vento forte. */
export function windResponse(speedMps: number): number {
  return speedMps <= 0 ? 0 : speedMps / (speedMps + WORLD_WIND.HALF_RESPONSE_MPS);
}

/** Mistura os fatores de bioma pelos pesos do chão, libera copa (`>= 1`) e soma bônus de altitude (teto 1,8). */
export function windBiomeFactor(
  weights: Partial<Record<string, number>>,
  altitudeM = 0,
  isCanopy = false,
): number {
  let sum = 0;
  let total = 0;
  for (const [biome, raw] of Object.entries(weights)) {
    if (!Object.hasOwn(BIOME_WIND_FACTOR, biome) || raw === undefined) continue;
    if (!Number.isFinite(raw) || raw <= 0) continue;
    sum += BIOME_WIND_FACTOR[biome as WorldBiome] * raw;
    total += raw;
  }
  const blended = total > 0 ? sum / total : 1;
  const base = isCanopy ? Math.max(blended, WORLD_WIND_HEIGHT.CANOPY_FACTOR) : blended;
  if (!Number.isFinite(altitudeM) || altitudeM <= WORLD_WIND_HEIGHT.ALTITUDE_START_M) {
    return Math.min(WORLD_WIND_HEIGHT.MAX_FACTOR, base);
  }
  const span = WORLD_WIND_HEIGHT.ALTITUDE_FULL_M - WORLD_WIND_HEIGHT.ALTITUDE_START_M;
  const ratio = Math.min(1, (altitudeM - WORLD_WIND_HEIGHT.ALTITUDE_START_M) / span);
  return Math.min(
    WORLD_WIND_HEIGHT.MAX_FACTOR,
    base + fade(ratio) * WORLD_WIND_HEIGHT.ALTITUDE_BONUS_MAX,
  );
}

/** Frequência própria do tronco (Hz): árvore alta oscila mais devagar. */
export function treeSwayFrequencyHz(heightM: number): number {
  return (
    WORLD_WIND_HEIGHT.TREE_BASE_FREQ_HZ *
    Math.sqrt(WORLD_WIND_HEIGHT.TREE_REF_HEIGHT_M / Math.max(heightM, 1))
  );
}

/** Amplitude de inclinação do tronco (m): 0 na calmaria e no máximo 1,5% da altura. */
export function treeSwayAmplitude(heightM: number, windSpeedMps: number): number {
  if (!Number.isFinite(heightM) || !Number.isFinite(windSpeedMps)) return 0;
  if (heightM <= 0 || windSpeedMps <= 0) return 0;
  return WORLD_WIND_HEIGHT.TREE_SWAY_SHARE * heightM * windResponse(windSpeedMps);
}
