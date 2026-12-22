import {
  type BlendedWeather,
  WORLD_WEATHER,
  type WorldWeatherCondition,
  type WorldWindState,
} from '@covenant/shared';

/**
 * Estado do clima que o céu desenha (MEL-62, ceu-e-clima-real.md §5): segue o clima real
 * misturado com uma transição de ~20 s, ou uma condição forçada por `?clima=` na URL.
 * Os relâmpagos saem de um sorteio determinístico pelo relógio (sem `Math.random`).
 */
export interface SkyWeatherTarget {
  readonly condition: WorldWeatherCondition;
  readonly cloudLow: number;
  readonly cloudMid: number;
  readonly cloudHigh: number;
  readonly precipitationMmH: number;
  readonly snowfallCmH: number;
  readonly visibilityM: number;
  /** Vento real (para onde sopra); nulo enquanto não chega clima. */
  readonly wind: WorldWindState | null;
  /** Clarão do relâmpago (0 a 1). */
  readonly flash: number;
}

interface WeatherNumbers {
  cloudLow: number;
  cloudMid: number;
  cloudHigh: number;
  precipitationMmH: number;
  snowfallCmH: number;
  visibilityM: number;
  windX: number;
  windZ: number;
}

type PresetRow = readonly [WorldWeatherCondition, number, number, number, number, number];

/** Condição forçada: nuvens baixa, média, alta, chuva (mm/h) e neve (cm/h). */
const PRESET_ROWS: readonly PresetRow[] = [
  ['clear', 0, 0, 0.05, 0, 0],
  ['partly', 0.3, 0.2, 0.3, 0, 0],
  ['overcast', 0.9, 0.7, 0.4, 0, 0],
  ['fog', 1, 0.4, 0.2, 0, 0],
  ['drizzle', 0.85, 0.6, 0.3, 0.3, 0],
  ['rain', 0.95, 0.8, 0.4, 4, 0],
  ['snow', 0.9, 0.7, 0.3, 0, 1.2],
  ['thunderstorm', 1, 0.95, 0.6, 12, 0],
];

const DEFAULT_SKY: WeatherNumbers = {
  cloudLow: 0.25,
  cloudMid: 0.15,
  cloudHigh: 0.2,
  precipitationMmH: 0,
  snowfallCmH: 0,
  visibilityM: 24_000,
  windX: 0,
  windZ: 0,
};

const LIGHTNING = {
  SLOT_SEC: 1,
  CHANCE_PER_SLOT: 0.12,
  DECAY_PER_SEC: 6,
  FORCED_WIND_MPS: 6,
} as const;

function presetFor(condition: WorldWeatherCondition): WeatherNumbers {
  const row = PRESET_ROWS.find(([name]) => name === condition) ?? PRESET_ROWS[1];
  const [, low, mid, high, rain, snow] = row ?? ['partly', 0.3, 0.2, 0.3, 0, 0];
  return {
    cloudLow: low,
    cloudMid: mid,
    cloudHigh: high,
    precipitationMmH: rain,
    snowfallCmH: snow,
    visibilityM: condition === 'fog' ? 400 : DEFAULT_SKY.visibilityM,
    windX: LIGHTNING.FORCED_WIND_MPS,
    windZ: 0,
  };
}

function fromBlend(blend: BlendedWeather): WeatherNumbers {
  return {
    cloudLow: blend.cloudLow,
    cloudMid: blend.cloudMid,
    cloudHigh: blend.cloudHigh,
    precipitationMmH: blend.precipitationMmH,
    snowfallCmH: blend.snowfallCmH,
    visibilityM: blend.visibilityM,
    windX: blend.windToX * blend.windSpeedMps,
    windZ: blend.windToZ * blend.windSpeedMps,
  };
}

/** Sorteio estável por fatia de tempo, igual em todos os clientes no mesmo instante. */
export function lightningStrikes(slot: number): boolean {
  const x = Math.sin(slot * 12.9898) * 43_758.5453;
  return x - Math.floor(x) < LIGHTNING.CHANCE_PER_SLOT;
}

function targetFor(
  forced: WorldWeatherCondition | null,
  blend: BlendedWeather | null,
): WeatherNumbers | null {
  if (forced) return presetFor(forced);
  return blend ? fromBlend(blend) : null;
}

function windState(value: WeatherNumbers, speed: number): WorldWindState {
  if (speed <= 0) return { dirX: 1, dirZ: 0, speedMps: 0 };
  return { dirX: value.windX / speed, dirZ: value.windZ / speed, speedMps: speed };
}

export interface SkyWeatherState {
  readonly step: (blend: BlendedWeather | null, dtSec: number, nowMs?: number) => SkyWeatherTarget;
}

export function createSkyWeatherState(forced: WorldWeatherCondition | null): SkyWeatherState {
  const value: WeatherNumbers = { ...DEFAULT_SKY };
  let condition: WorldWeatherCondition = forced ?? 'partly';
  let flash = 0;
  let lastSlot = Number.NaN;
  let hasReal = forced !== null;
  return {
    step: (blend, dtSec, nowMs = Date.now()) => {
      const target = targetFor(forced, blend);
      if (blend && !forced) {
        condition = blend.condition;
        hasReal = true;
      }
      const k = 1 - Math.exp(-dtSec / (WORLD_WEATHER.TRANSITION_SEC / 3));
      if (target) {
        for (const key of Object.keys(value) as (keyof WeatherNumbers)[]) {
          value[key] += (target[key] - value[key]) * k;
        }
      }
      const slot = Math.floor(nowMs / 1000 / LIGHTNING.SLOT_SEC);
      flash = Math.max(0, flash - LIGHTNING.DECAY_PER_SEC * dtSec);
      if (condition === 'thunderstorm' && slot !== lastSlot && lightningStrikes(slot)) flash = 1;
      lastSlot = slot;
      const speed = Math.hypot(value.windX, value.windZ);
      return {
        condition,
        cloudLow: value.cloudLow,
        cloudMid: value.cloudMid,
        cloudHigh: value.cloudHigh,
        precipitationMmH: value.precipitationMmH,
        snowfallCmH: value.snowfallCmH,
        visibilityM: value.visibilityM,
        wind: hasReal ? windState(value, speed) : null,
        flash,
      };
    },
  };
}
