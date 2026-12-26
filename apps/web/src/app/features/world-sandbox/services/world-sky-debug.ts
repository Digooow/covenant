import type { Scene } from '@babylonjs/core/scene';
import { WORLD_WEATHER_CONDITIONS, type WorldWeatherCondition } from '@covenant/shared';

/**
 * Atalhos de conferência do céu (MEL-62) pela URL do mundo, para a versão local testar sem
 * esperar o relógio nem o clima: `?ceuHora=2026-12-21T23:00:00Z` fixa o instante (o céu anda
 * a partir dele) e `?clima=rain` força uma condição. `?semCeu` esconde o domo do céu e pinta o
 * fundo de magenta: o que continuar escuro entre o chão e o céu é outra malha, não o domo.
 */
export interface SkyDebugOverrides {
  readonly clockOffsetMs: number;
  readonly condition: WorldWeatherCondition | null;
  readonly hideSky: boolean;
}

const NO_OVERRIDES: SkyDebugOverrides = { clockOffsetMs: 0, condition: null, hideSky: false };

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
    hideSky: params.has('semCeu'),
  };
}

export function readSkyDebugOverrides(nowMs: number): SkyDebugOverrides {
  return parseSkyDebugOverrides(globalThis.location?.search ?? '', nowMs);
}

/** Diagnóstico `?semCeu`: sem domo e com fundo magenta, para ver o que fica entre o chão e o céu. */
export function showSkyBackdropProbe(scene: Scene, dome: { isVisible: boolean }): void {
  dome.isVisible = false;
  scene.clearColor.set(1, 0, 1, 1);
}
