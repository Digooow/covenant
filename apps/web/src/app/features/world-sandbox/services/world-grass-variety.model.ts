import { coverNoise } from './world-ground-cover.model';
import paletteData from './world-grass-palettes.data.json';

/**
 * Variedade natural do gramado: altura e cor mudam em manchas de ruído (várias escalas),
 * não em ondas regulares nem só por sorteio de cada tufo. Assim aparecem trechos de grama
 * baixa ao lado de capim alto, verde-escuro ao lado de verde-amarelado e oliva, e manchas
 * secas, como num pasto de verdade.
 */

export type Rgb = readonly [number, number, number];

/** Paletas de cor (multiplicadores RGB) em dados: verde do pasto, oliva, palha, lâminas soltas e ervas. */
export const GRASS_PALETTES = paletteData as unknown as {
  readonly meadowHues: readonly Rgb[];
  readonly olive: Rgb;
  readonly straw: Rgb;
  readonly oddBlades: readonly (readonly [number, Rgb])[];
} & Readonly<Record<'clover' | 'lawnMat' | 'weeds' | 'seedGrass' | 'broadleaf', readonly Rgb[]>>;
const {
  meadowHues: MEADOW_HUES,
  olive: OLIVE,
  straw: STRAW,
  oddBlades: ODD_BLADES,
} = GRASS_PALETTES;

const HEIGHT = {
  BROAD_CELL_M: 21,
  FINE_CELL_M: 6,
  LAWN: 0.46,
  SPAN: 0.62,
  FINE_SWING: 0.3,
  DRY_BONUS: 0.25,
  FOREST_BONUS: 0.25,
  CLUMP_MIN: 0.72,
  CLUMP_SPAN: 0.56,
  TALL_CHANCE: 0.06,
  TALL_BOOST: 1.35,
  SALT: 401,
} as const;

const TONE = {
  HUE_CELL_M: 15,
  OLIVE_CELL_M: 27,
  DRY_CELL_M: 19,
  DRY_START: 0.58,
  DRY_GAIN: 2.2,
  DRY_MAX: 0.55,
  JITTER: 0.16,
  SALT: 411,
} as const;

const smooth = (t: number) => t * t * (3 - 2 * t);

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/** Ruído de valor suave (0..1) numa grade de `cellM` metros. */
export function valueNoise(x: number, z: number, cellM: number, salt: number): number {
  const gx = x / cellM;
  const gz = z / cellM;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const u = smooth(gx - ix);
  const v = smooth(gz - iz);
  const top = lerp(coverNoise(ix, iz, salt), coverNoise(ix + 1, iz, salt), u);
  const bottom = lerp(coverNoise(ix, iz + 1, salt), coverNoise(ix + 1, iz + 1, salt), u);
  return lerp(top, bottom, v);
}

/** Duas oitavas de ruído: manchas grandes com borda irregular. */
export function patchNoise(x: number, z: number, cellM: number, salt: number): number {
  return valueNoise(x, z, cellM, salt) * 0.68 + valueNoise(x, z, cellM / 2.6, salt + 1) * 0.32;
}

/** Altura-base do gramado no ponto (multiplica a escala do tufo). */
export function meadowHeightAt(x: number, z: number, dry: number, forest: number): number {
  const broad = smooth(
    Math.min(1, Math.max(0, (patchNoise(x, z, HEIGHT.BROAD_CELL_M, HEIGHT.SALT) - 0.22) / 0.56)),
  );
  const fine = valueNoise(x, z, HEIGHT.FINE_CELL_M, HEIGHT.SALT + 3) - 0.5;
  return (
    HEIGHT.LAWN +
    broad * HEIGHT.SPAN +
    fine * HEIGHT.FINE_SWING +
    dry * HEIGHT.DRY_BONUS +
    forest * HEIGHT.FOREST_BONUS
  );
}

/**
 * Fator de altura de cada tufo: espalha alturas dentro da mesma mancha e, de vez em quando,
 * solta um tufo bem mais alto que os vizinhos.
 */
export function clumpHeightFactor(x: number, z: number, salt: number): number {
  const spread = HEIGHT.CLUMP_MIN + coverNoise(x, z, salt + 7) * HEIGHT.CLUMP_SPAN;
  return coverNoise(x, z, salt + 8) < HEIGHT.TALL_CHANCE ? spread * HEIGHT.TALL_BOOST : spread;
}

function oddBlade(x: number, z: number): Rgb | null {
  const roll = coverNoise(x, z, 17);
  let edge = 0;
  for (const [chance, tint] of ODD_BLADES) {
    edge += chance;
    if (roll < edge) return tint;
  }
  return null;
}

/** Cor do tufo: matiz por manchas, puxada para oliva e para palha onde o ruído e o bioma secam. */
export function meadowTint(x: number, z: number, dryMix: number): Rgb {
  const odd = oddBlade(x, z);
  if (odd) return odd;
  const hue = patchNoise(x, z, TONE.HUE_CELL_M, TONE.SALT) * (MEADOW_HUES.length - 1);
  const band = Math.min(MEADOW_HUES.length - 2, Math.floor(hue));
  const base = mixRgb(
    MEADOW_HUES[band] ?? OLIVE,
    MEADOW_HUES[band + 1] ?? OLIVE,
    smooth(hue - band),
  );
  const olive = smooth(
    Math.max(0, patchNoise(x, z, TONE.OLIVE_CELL_M, TONE.SALT + 4) - 0.45) * 1.8,
  );
  const yellowing =
    Math.max(0, patchNoise(x, z, TONE.DRY_CELL_M, TONE.SALT + 8) - TONE.DRY_START) * TONE.DRY_GAIN;
  const dry = Math.min(1, dryMix + yellowing * TONE.DRY_MAX);
  const jitter = 1 + (coverNoise(x, z, 9) - 0.5) * TONE.JITTER;
  const [r, g, b] = mixRgb(mixRgb(base, OLIVE, Math.min(1, olive)), STRAW, dry);
  return [r * jitter, g * jitter, b * jitter];
}

/** Cor de uma planta rasteira: escolhe na paleta da espécie por manchas de ~7 m, com um pouco de sorteio. */
export function herbTint(x: number, z: number, palette: readonly Rgb[], salt: number): Rgb {
  const pick = valueNoise(x, z, 7, salt) * 0.75 + coverNoise(x, z, salt + 1) * 0.25;
  const index = Math.min(palette.length - 1, Math.floor(pick * palette.length));
  const tone = 0.88 + coverNoise(x, z, salt + 2) * 0.22;
  const [r, g, b] = palette[index] ?? [1, 1, 1];
  return [r * tone, g * tone, b * tone];
}
