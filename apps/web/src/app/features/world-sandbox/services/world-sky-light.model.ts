import type { SkyHorizontal } from '@covenant/shared';

/**
 * Luz do céu real (MEL-62, docs/design-de-jogo/ceu-e-clima-real.md §5.1): a partir do sol, da
 * lua e das nuvens, decide a luz direcional, a luz ambiente e o `skyTint` que os shaders
 * próprios (grama, copas, floresta do horizonte) multiplicam na cor final.
 */
export const SKY_LIGHT = {
  /** Sol abaixo disso (graus) é noite fechada; acima de `DAY_ALT` é dia cheio. */
  NIGHT_ALT: -12,
  HORIZON_ALT: -1,
  DAY_ALT: 8,
  /** Até esta altura o sol ainda tinge a luz de dourado (manhã e fim de tarde longos). */
  GOLDEN_ALT: 24,
  /** Piso de luz à noite sem lua: a luz das estrelas e da Via Láctea (o jogador enxerga o chão). */
  NIGHT_FLOOR: 0.14,
  /** Quanto o céu encoberto tira da luz das estrelas (o piso nunca some de todo). */
  STARLIGHT_CLOUD_DIM: 0.3,
  MOON_GAIN: 0.26,
  MOON_KEY: 0.36,
  /** Brilho da lua refletido na água, perto da força do luar (o do sol fica inteiro). */
  MOON_GLINT: 0.7,
  CLOUD_SUN_DIM: 0.75,
  CLOUD_AMBIENT_DIM: 0.3,
  /** Sol mais forte que o céu: encosta virada para o sol clara, a do outro lado azulada. */
  KEY_INTENSITY: 1.0,
  FILL_INTENSITY: 0.62,
  /** Parte do céu que fica à noite (o céu mais fraco de dia não pode apagar a noite). */
  NIGHT_FILL_SHARE: 0.7,
} as const;

type Rgb = readonly [number, number, number];

const COLORS = {
  NOON_SUN: [1, 0.93, 0.8],
  GOLDEN_SUN: [1, 0.66, 0.36],
  MOON: [0.62, 0.72, 1],
  DAY_TINT: [1, 1, 1],
  GOLDEN_TINT: [1, 0.88, 0.74],
  NIGHT_TINT: [0.5, 0.6, 0.95],
  DAY_SKY_FILL: [0.8, 0.88, 1],
  NIGHT_SKY_FILL: [0.42, 0.5, 0.78],
  DAY_GROUND: [0.66, 0.62, 0.56],
  NIGHT_GROUND: [0.18, 0.2, 0.28],
} as const satisfies Record<string, Rgb>;

export interface SkyCloudInput {
  readonly cloudLow: number;
  readonly cloudMid: number;
}

export interface SkyLightState {
  /** 0 noite fechada, 1 dia cheio (passa pelo crepúsculo). */
  readonly day: number;
  /** Direção da luz que vai para o chão (sol de dia, lua de noite), no mundo. */
  readonly lightDir: readonly [number, number, number];
  readonly keyIntensity: number;
  readonly keyColor: Rgb;
  readonly fillIntensity: number;
  readonly fillColor: Rgb;
  readonly groundColor: Rgb;
  readonly skyTint: Rgb;
  /** Visibilidade das estrelas (0 a 1): some no crepúsculo e com nuvens. */
  readonly starVisibility: number;
  /**
   * Cor e força do brilho do astro refletido na água: o sol inteiro, a lua só com a força do
   * luar e nada quando os dois estão abaixo do horizonte. Antes a lua acendia na água um brilho
   * do tamanho e da força do sol (o "sol baixo" visto do voo alto, 26/12).
   */
  readonly glintColor: Rgb;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function scaleRgb(c: Rgb, s: number): Rgb {
  return [c[0] * s, c[1] * s, c[2] * s];
}

/** Calcula a luz do céu para o sol e a lua do instante e as nuvens da região. */
export function skyLightState(
  sun: SkyHorizontal,
  moon: SkyHorizontal,
  moonIllumination: number,
  clouds: SkyCloudInput,
): SkyLightState {
  const day = smoothstep(SKY_LIGHT.NIGHT_ALT, SKY_LIGHT.DAY_ALT, sun.altitudeDeg);
  const sunUp = smoothstep(SKY_LIGHT.HORIZON_ALT, SKY_LIGHT.DAY_ALT, sun.altitudeDeg);
  const moonUp = smoothstep(SKY_LIGHT.HORIZON_ALT, SKY_LIGHT.DAY_ALT, moon.altitudeDeg);
  const golden = 1 - smoothstep(SKY_LIGHT.DAY_ALT, SKY_LIGHT.GOLDEN_ALT, sun.altitudeDeg);
  const overcast = Math.max(clouds.cloudLow, clouds.cloudMid);
  const cloudDim = 1 - SKY_LIGHT.CLOUD_SUN_DIM * overcast;
  const moonLight = moonUp * moonIllumination * (1 - day);
  const starlight = SKY_LIGHT.NIGHT_FLOOR * (1 - SKY_LIGHT.STARLIGHT_CLOUD_DIM * overcast);
  const nightLevel = starlight + SKY_LIGHT.MOON_GAIN * moonLight;
  const level =
    (nightLevel + (1 - nightLevel) * day) * (1 - SKY_LIGHT.CLOUD_AMBIENT_DIM * overcast);
  const useMoon = sun.altitudeDeg < SKY_LIGHT.HORIZON_ALT && moon.altitudeDeg > 0;
  const source = useMoon ? moon : sun;
  const sunKey = SKY_LIGHT.KEY_INTENSITY * sunUp * cloudDim;
  const moonKey = SKY_LIGHT.KEY_INTENSITY * SKY_LIGHT.MOON_KEY * moonLight * cloudDim;
  const tint = mixRgb(
    scaleRgb(COLORS.NIGHT_TINT, nightLevel),
    mixRgb(COLORS.DAY_TINT, COLORS.GOLDEN_TINT, golden * sunUp),
    day,
  );
  return {
    day,
    lightDir: [-source.x, -Math.max(source.y, 0.05), -source.z],
    keyIntensity: useMoon ? moonKey : sunKey,
    keyColor: useMoon ? COLORS.MOON : mixRgb(COLORS.NOON_SUN, COLORS.GOLDEN_SUN, golden),
    glintColor: useMoon
      ? scaleRgb(COLORS.MOON, SKY_LIGHT.MOON_GLINT * moonLight * cloudDim)
      : scaleRgb(COLORS.DAY_TINT, sunUp * cloudDim),
    fillIntensity:
      SKY_LIGHT.FILL_INTENSITY *
      (SKY_LIGHT.NIGHT_FILL_SHARE + (1 - SKY_LIGHT.NIGHT_FILL_SHARE) * level),
    fillColor: mixRgb(scaleRgb(COLORS.NIGHT_SKY_FILL, nightLevel * 2), COLORS.DAY_SKY_FILL, day),
    groundColor: mixRgb(COLORS.NIGHT_GROUND, COLORS.DAY_GROUND, day),
    skyTint: scaleRgb(tint, 1 - SKY_LIGHT.CLOUD_AMBIENT_DIM * overcast * day),
    starVisibility:
      (1 - smoothstep(SKY_LIGHT.NIGHT_ALT, SKY_LIGHT.HORIZON_ALT, sun.altitudeDeg)) *
      (1 - overcast),
  };
}
