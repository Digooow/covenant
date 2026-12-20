import { fade, latticeValue } from './world-periodic-noise';

/** Vento global do mundo (MEL-49, docs/design-de-jogo/vento.md). Só visual no MVP. */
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
