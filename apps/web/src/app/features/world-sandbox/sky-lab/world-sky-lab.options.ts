import type { TemperateSeason, WorldWeatherCondition } from '@covenant/shared';
import type { SkyLabWeather } from '../../../core/engine-ports/world-sky-lab.port';
import type { MoonQuarter, SunMoment } from './world-sky-lab.clock';

/** Botões e controles deslizantes do painel "Céu e clima". */
export const SUN_MOMENT_CHOICES: readonly (readonly [SunMoment, string])[] = [
  ['dawn', 'Amanhecer'],
  ['noon', 'Meio-dia'],
  ['dusk', 'Pôr do sol'],
  ['night', 'Noite'],
];

export const WEATHER_CHOICES: readonly (readonly [WorldWeatherCondition, string])[] = [
  ['clear', 'Céu aberto'],
  ['partly', 'Algumas nuvens'],
  ['overcast', 'Nublado'],
  ['fog', 'Neblina'],
  ['drizzle', 'Garoa'],
  ['rain', 'Chuva'],
  ['snow', 'Neve'],
  ['thunderstorm', 'Tempestade'],
];

export const SEASON_CHOICES: readonly (readonly [TemperateSeason, string])[] = [
  ['summer', 'Verão'],
  ['autumn', 'Outono'],
  ['winter', 'Inverno'],
  ['spring', 'Primavera'],
];

export const MOON_CHOICES: readonly (readonly [MoonQuarter, string])[] = [
  ['new', 'Nova'],
  ['first-quarter', 'Crescente'],
  ['full', 'Cheia'],
  ['last-quarter', 'Minguante'],
];

/** A neblina começa abaixo de 10 km de visibilidade; 50 m é o mais fechado que o céu desenha. */
const FOG_VISIBILITY = { CLEAR_M: 24_000, FROM_M: 10_000, TO_M: 50 } as const;
const PERCENT = 100;
const KMH_PER_MPS = 3.6;
const WIND_NAMES = [
  'norte',
  'nordeste',
  'leste',
  'sudeste',
  'sul',
  'sudoeste',
  'oeste',
  'noroeste',
] as const;

export function fogPercentFor(visibilityM: number): number {
  const { FROM_M: from, TO_M: to } = FOG_VISIBILITY;
  if (visibilityM >= from) return 0;
  const share = Math.log(from / Math.max(to, visibilityM)) / Math.log(from / to);
  return Math.round(share * PERCENT);
}

export function visibilityForFog(percent: number): number {
  const { FROM_M: from, TO_M: to, CLEAR_M: clear } = FOG_VISIBILITY;
  return percent <= 0 ? clear : Math.round(from * (to / from) ** (percent / PERCENT));
}

export interface SkyLabSlider {
  readonly id: string;
  readonly label: string;
  readonly max: number;
  readonly step: number;
  readonly read: (weather: SkyLabWeather) => number;
  readonly change: (value: number) => Partial<SkyLabWeather>;
  readonly text: (value: number) => string;
}

type ScaledKey = Exclude<keyof SkyLabWeather, 'condition' | 'visibilityM' | 'windToDeg'>;
type ScaledRow = readonly [
  key: ScaledKey,
  label: string,
  max: number,
  step: number,
  scale: number,
  unit: string,
];

const CLOUD_AND_RAIN_ROWS: readonly ScaledRow[] = [
  ['cloudLow', 'Nuvens baixas', 100, 5, PERCENT, '%'],
  ['cloudMid', 'Nuvens médias', 100, 5, PERCENT, '%'],
  ['cloudHigh', 'Nuvens altas', 100, 5, PERCENT, '%'],
  ['precipitationMmH', 'Chuva', 12, 0.1, 1, ' mm/h'],
  ['snowfallCmH', 'Neve', 3, 0.1, 1, ' cm/h'],
  ['windSpeedMps', 'Vento', 120, 1, KMH_PER_MPS, ' km/h'],
];

function scaledSlider([key, label, max, step, scale, unit]: ScaledRow): SkyLabSlider {
  const digits = step < 1 ? 1 : 0;
  return {
    id: key,
    label,
    max,
    step,
    read: (weather) => Number((weather[key] * scale).toFixed(digits)),
    change: (value) => ({ [key]: value / scale }),
    text: (value) => `${value.toLocaleString('pt-BR')}${unit}`,
  };
}

export const WEATHER_SLIDERS: readonly SkyLabSlider[] = [
  ...CLOUD_AND_RAIN_ROWS.map((row) => scaledSlider(row)),
  {
    id: 'windToDeg',
    label: 'Vento sopra para',
    max: 315,
    step: 45,
    read: (weather) => weather.windToDeg,
    change: (value) => ({ windToDeg: value }),
    text: (value) => WIND_NAMES[Math.round(value / 45) % WIND_NAMES.length] ?? 'norte',
  },
  {
    id: 'fog',
    label: 'Neblina',
    max: 100,
    step: 5,
    read: (weather) => fogPercentFor(weather.visibilityM),
    change: (value) => ({ visibilityM: visibilityForFog(value) }),
    text: (value) =>
      value <= 0 ? 'sem neblina' : `vê até ${visibilityForFog(value).toLocaleString('pt-BR')} m`,
  },
];
