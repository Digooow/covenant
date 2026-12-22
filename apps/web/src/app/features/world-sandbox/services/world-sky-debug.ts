import { WORLD_WEATHER_CONDITIONS, type WorldWeatherCondition } from '@covenant/shared';

/**
 * Atalhos de conferência do céu (MEL-62) pela URL do mundo, para a versão local testar sem
 * esperar o relógio nem o clima: `?ceuHora=2026-12-21T23:00:00Z` fixa o instante (o céu anda
 * a partir dele) e `?clima=rain` força uma condição.
 */
export interface SkyDebugOverrides {
  readonly clockOffsetMs: number;
  readonly condition: WorldWeatherCondition | null;
}

const NO_OVERRIDES: SkyDebugOverrides = { clockOffsetMs: 0, condition: null };

function isCondition(value: string | null): value is WorldWeatherCondition {
  return value !== null && (WORLD_WEATHER_CONDITIONS as readonly string[]).includes(value);
}

export function parseSkyDebugOverrides(search: string, nowMs: number): SkyDebugOverrides {
  if (!search) return NO_OVERRIDES;
  const params = new URLSearchParams(search);
  const fixed = Date.parse(params.get('ceuHora') ?? '');
  const condition = params.get('clima');
  return {
    clockOffsetMs: Number.isFinite(fixed) ? fixed - nowMs : 0,
    condition: isCondition(condition) ? condition : null,
  };
}

export function readSkyDebugOverrides(nowMs: number): SkyDebugOverrides {
  return parseSkyDebugOverrides(globalThis.location?.search ?? '', nowMs);
}
