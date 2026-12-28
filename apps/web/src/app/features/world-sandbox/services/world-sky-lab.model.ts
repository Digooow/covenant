import {
  type WorldMapLayout,
  type WorldWeatherAlert,
  type WorldWeatherClimate,
  type WorldWeatherCondition,
  earthCoordinatesAt,
} from '@covenant/shared';
import type {
  SkyLabSource,
  SkyLabState,
  SkyLabWeather,
} from '../../../core/engine-ports/world-sky-lab.port';
import type { SkyDebugOverrides } from './world-sky-debug';

/**
 * Céu de teste (pedido do responsável, 27/12: trocar hora e clima dentro do jogo). O painel do
 * criador escreve um `SkyLabState`; aqui ficam os climas prontos e o que o céu lê a cada quadro.
 */
const SKY_LAB = {
  CLEAR_VISIBILITY_M: 24_000,
  FOG_VISIBILITY_M: 400,
  PRESET_WIND_MPS: 6,
  PRESET_WIND_TO_DEG: 90,
  /** Data de teste mais longe que isto não combina com a chuva e o frio reais de 30 dias. */
  CLIMATE_VALID_MS: 86_400_000,
  /** O funil real leva um minuto para se formar; no teste, 3 segundos. */
  EVENT_SPEED: 20,
  TORNADO_RADIUS_KM: 1,
} as const;

type PresetRow = readonly [WorldWeatherCondition, number, number, number, number, number];

/** Clima pronto: nuvens baixa, média, alta, chuva (mm/h) e neve (cm/h). */
const PRESET_ROWS: readonly PresetRow[] = [
  ['clear', 0.18, 0.08, 0.15, 0, 0],
  ['partly', 0.3, 0.2, 0.3, 0, 0],
  ['overcast', 0.9, 0.7, 0.4, 0, 0],
  ['fog', 1, 0.4, 0.2, 0, 0],
  ['drizzle', 0.85, 0.6, 0.3, 0.3, 0],
  ['rain', 0.95, 0.8, 0.4, 4, 0],
  ['snow', 0.9, 0.7, 0.3, 0, 1.2],
  ['thunderstorm', 1, 0.95, 0.6, 12, 0],
];

export const REAL_SKY: SkyLabState = {
  clockOffsetMs: 0,
  weather: null,
  tornadoAt: null,
  frozenWater: false,
};

export function skyLabPreset(condition: WorldWeatherCondition): SkyLabWeather {
  const row = PRESET_ROWS.find(([name]) => name === condition);
  const [, cloudLow, cloudMid, cloudHigh, precipitationMmH, snowfallCmH] = row ?? [
    condition,
    0,
    0,
    0,
    0,
    0,
  ];
  return {
    condition,
    cloudLow,
    cloudMid,
    cloudHigh,
    precipitationMmH,
    snowfallCmH,
    visibilityM: condition === 'fog' ? SKY_LAB.FOG_VISIBILITY_M : SKY_LAB.CLEAR_VISIBILITY_M,
    windSpeedMps: SKY_LAB.PRESET_WIND_MPS,
    windToDeg: SKY_LAB.PRESET_WIND_TO_DEG,
  };
}

/** Estado inicial pelos atalhos `?ceuHora=` e `?clima=` da URL. */
export function skyLabFromDebug(debug: SkyDebugOverrides): SkyLabState {
  return {
    ...REAL_SKY,
    clockOffsetMs: debug.clockOffsetMs,
    weather: debug.condition ? skyLabPreset(debug.condition) : null,
  };
}

function testTornado(layout: WorldMapLayout, state: SkyLabState): readonly WorldWeatherAlert[] {
  if (!state.tornadoAt) return [];
  return [
    {
      kind: 'tornado',
      ...earthCoordinatesAt(layout, state.tornadoAt),
      radiusKm: SKY_LAB.TORNADO_RADIUS_KM,
      expiresAt: new Date(0).toISOString(),
      headline: 'Tornado de teste',
    },
  ];
}

export interface SkyLabFollower {
  readonly state: () => SkyLabState;
  /** Verdadeiro só no quadro em que o painel mudou alguma coisa. */
  readonly changed: () => boolean;
  readonly climate: (real: WorldWeatherClimate | null) => WorldWeatherClimate | null;
  readonly alerts: (real: readonly WorldWeatherAlert[]) => readonly WorldWeatherAlert[];
  /** Tempo do quadro para os eventos: acelerado depois que o painel mexeu no céu. */
  readonly eventDtSec: (dtSec: number) => number;
}

export function followSkyLab(layout: WorldMapLayout, source: SkyLabSource): SkyLabFollower {
  let state: SkyLabState | null = null;
  let tornado: readonly WorldWeatherAlert[] = [];
  let touched = false;
  return {
    state: () => state ?? source.read(),
    changed: () => {
      const next = source.read();
      if (next === state) return false;
      touched = state !== null;
      state = next;
      tornado = testTornado(layout, next);
      return true;
    },
    climate: (real) =>
      Math.abs(state?.clockOffsetMs ?? 0) > SKY_LAB.CLIMATE_VALID_MS ? null : real,
    alerts: (real) => (tornado.length > 0 ? tornado : real),
    eventDtSec: (dtSec) => (touched ? dtSec * SKY_LAB.EVENT_SPEED : dtSec),
  };
}
