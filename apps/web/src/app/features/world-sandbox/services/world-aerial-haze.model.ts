/**
 * Perspectiva aérea (doc 37 §4): o ar clareia e azula o fundo com a distância, sempre ligada.
 * Ao subir, a coluna de ar até a câmera fica mais fina e a névoa afina junto; com neblina,
 * chuva ou neve de verdade vale a mais densa das duas.
 */
export const AERIAL_HAZE = {
  /** Visibilidade com tempo limpo ao nível do chão (m), na definição de 2% de contraste. */
  CLEAR_VISIBILITY_M: 60_000,
  CONTRAST: 0.02,
  /** Escala de altura da névoa (m): a densidade do ar cai e^-1 a cada 1,5 km. */
  SCALE_HEIGHT_M: 1_500,
  /** Piso do afinamento pela altitude: o horizonte nunca fica seco contra o céu. */
  MIN_ALTITUDE_SHARE: 0.1,
  /** Sol abaixo disso (seno da altura) é noite; acima de `DAY_SIN` é dia cheio. */
  NIGHT_SIN: -0.18,
  DAY_SIN: 0.26,
  /** Mudança mínima de densidade (fração) ou cor para reaplicar nos materiais. */
  DENSITY_EPSILON: 0.01,
  COLOR_EPSILON: 0.004,
} as const;

type Rgb = readonly [number, number, number];

const HAZE_COLORS = {
  DAY: [0.6, 0.71, 0.86],
  LOW_SUN: [0.84, 0.68, 0.56],
  NIGHT: [0.05, 0.06, 0.09],
} as const satisfies Record<string, Rgb>;

export interface AerialHazeInput {
  /** Altura da câmera acima do nível do mar (m). */
  readonly eyeAltitudeM: number;
  /** Seno da altura do sol (componente y da direção do sol). */
  readonly sunSin: number;
  /** Densidade da neblina do clima (0 com tempo limpo). */
  readonly weatherDensity: number;
  /** Cinza da neblina do clima já ajustado ao dia. */
  readonly weatherColor: Rgb;
}

export interface AerialHaze {
  readonly density: number;
  readonly color: Rgb;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Fração da densidade do chão que sobra na média da coluna de ar até a câmera. */
export function altitudeHazeShare(eyeAltitudeM: number): number {
  const { SCALE_HEIGHT_M, MIN_ALTITUDE_SHARE } = AERIAL_HAZE;
  const height = Math.max(0, eyeAltitudeM);
  if (height < 1) return 1;
  const share = (SCALE_HEIGHT_M / height) * (1 - Math.exp(-height / SCALE_HEIGHT_M));
  return Math.max(MIN_ALTITUDE_SHARE, Math.min(1, share));
}

/** Densidade exponencial do ar limpo ao nível do chão. */
export function clearAirDensity(): number {
  return -Math.log(AERIAL_HAZE.CONTRAST) / AERIAL_HAZE.CLEAR_VISIBILITY_M;
}

/** Cor do horizonte com tempo limpo pela altura do sol: noite, sol baixo quente e dia. */
export function clearHazeColor(sunSin: number): Rgb {
  const day = smoothstep(AERIAL_HAZE.NIGHT_SIN, AERIAL_HAZE.DAY_SIN, sunSin);
  const lowSun = 1 - Math.abs(day * 2 - 1);
  return mixRgb(mixRgb(HAZE_COLORS.NIGHT, HAZE_COLORS.DAY, day), HAZE_COLORS.LOW_SUN, lowSun * 0.6);
}

export function aerialHaze(input: AerialHazeInput): AerialHaze {
  const clear = clearAirDensity() * altitudeHazeShare(input.eyeAltitudeM);
  const density = Math.max(clear, input.weatherDensity);
  const weatherShare = density > 0 ? clamp01(input.weatherDensity / density) : 0;
  return {
    density,
    color: mixRgb(clearHazeColor(input.sunSin), input.weatherColor, weatherShare),
  };
}

/** Diz se a névoa nova difere o bastante da aplicada para valer reenviar aos materiais. */
export function hazeChanged(previous: AerialHaze | null, next: AerialHaze): boolean {
  if (!previous) return true;
  const { DENSITY_EPSILON, COLOR_EPSILON } = AERIAL_HAZE;
  const densityDelta = Math.abs(next.density - previous.density) / Math.max(previous.density, 1e-9);
  if (densityDelta > DENSITY_EPSILON) return true;
  return next.color.some(
    (channel, index) => Math.abs(channel - (previous.color[index] ?? 0)) > COLOR_EPSILON,
  );
}
