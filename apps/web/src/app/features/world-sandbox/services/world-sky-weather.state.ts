import {
  type BlendedWeather,
  WORLD_WEATHER,
  type WorldWeatherCondition,
  type WorldWindState,
} from '@covenant/shared';
import type { SkyLabWeather } from '../../../core/engine-ports/world-sky-lab.port';

/**
 * Estado do clima que o céu desenha (MEL-62, ceu-e-clima-real.md §5): segue o clima real
 * misturado com uma transição de ~20 s, ou o clima de teste (painel do criador ou `?clima=`),
 * que entra e sai em ~2 s.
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
} as const;

/** Troca pelo painel: quanto dura a transição rápida e o ritmo dela. */
const QUICK = { WINDOW_SEC: 3, TIME_CONSTANT_SEC: 0.5 } as const;
const DEG = Math.PI / 180;

function fromLab(lab: SkyLabWeather): WeatherNumbers {
  return {
    cloudLow: lab.cloudLow,
    cloudMid: lab.cloudMid,
    cloudHigh: lab.cloudHigh,
    precipitationMmH: lab.precipitationMmH,
    snowfallCmH: lab.snowfallCmH,
    visibilityM: lab.visibilityM,
    windX: Math.sin(lab.windToDeg * DEG) * lab.windSpeedMps,
    windZ: Math.cos(lab.windToDeg * DEG) * lab.windSpeedMps,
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

function windState(value: WeatherNumbers, speed: number): WorldWindState {
  if (speed <= 0) return { dirX: 1, dirZ: 0, speedMps: 0 };
  return { dirX: value.windX / speed, dirZ: value.windZ / speed, speedMps: speed };
}

export interface SkyWeatherState {
  /** Põe o clima de teste no lugar do real; nulo volta ao real. A troca é rápida. */
  readonly force: (weather: SkyLabWeather | null) => void;
  readonly step: (blend: BlendedWeather | null, dtSec: number, nowMs?: number) => SkyWeatherTarget;
}

export function createSkyWeatherState(): SkyWeatherState {
  const value: WeatherNumbers = { ...DEFAULT_SKY };
  let forced: SkyLabWeather | null = null;
  let forcedNumbers: WeatherNumbers | null = null;
  let quickSec = 0;
  let flash = 0;
  let lastSlot = Number.NaN;

  const approach = (target: WeatherNumbers, dtSec: number): void => {
    const constant = quickSec > 0 ? QUICK.TIME_CONSTANT_SEC : WORLD_WEATHER.TRANSITION_SEC / 3;
    const k = 1 - Math.exp(-dtSec / constant);
    quickSec = Math.max(0, quickSec - dtSec);
    for (const key of Object.keys(value) as (keyof WeatherNumbers)[]) {
      value[key] += (target[key] - value[key]) * k;
    }
  };

  return {
    force: (weather) => {
      if (weather === forced) return;
      forced = weather;
      forcedNumbers = weather ? fromLab(weather) : null;
      quickSec = QUICK.WINDOW_SEC;
    },
    step: (blend, dtSec, nowMs = Date.now()) => {
      const condition = forced?.condition ?? blend?.condition ?? 'partly';
      approach(forcedNumbers ?? (blend ? fromBlend(blend) : DEFAULT_SKY), dtSec);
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
        wind: forced || blend ? windState(value, speed) : null,
        flash,
      };
    },
  };
}
