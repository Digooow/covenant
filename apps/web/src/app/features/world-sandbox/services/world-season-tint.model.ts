import {
  type SeasonWeights,
  TEMPERATE_SEASONS,
  type TropicalSeason,
  type WorldWeatherClimate,
  worldSeasonAt,
} from '@covenant/shared';

/**
 * Cor das plantas pela estação real (MEL-62, estacoes-e-duracao-real.md §2 e
 * biomas-e-ecologia.md §3.1). Cada material próprio recebe um tom por grupo de planta, que
 * multiplica o `skyTint` da luz do céu: sem shader novo e sem custo por quadro.
 */
export type SeasonGroup = 'broadleaf' | 'ipe' | 'evergreen' | 'grass' | 'mixed';

type Rgb = readonly [number, number, number];
type SeasonRow = readonly [spring: Rgb, summer: Rgb, autumn: Rgb, winter: Rgb];

const SAME: Rgb = [1, 1, 1];

/** Tons relativos à cor de verão (folha 2–3), pela tabela do §3.1. */
export const SEASON_TINTS: Readonly<Record<SeasonGroup, SeasonRow>> = {
  /** Caducifólias: folha nova, verde, âmbar e rubi, galhos pardos. */
  broadleaf: [[0.95, 1.06, 0.9], SAME, [1.35, 0.92, 0.5], [0.82, 0.74, 0.62]],
  /** Ipês: floração no fim do inverno, folha no resto do ano. */
  ipe: [[1.1, 1, 0.85], SAME, [1, 0.98, 0.95], [0.95, 0.92, 0.85]],
  /** Coníferas e araucária: quase não mudam. */
  evergreen: [[1, 1.02, 0.98], SAME, [0.98, 0.98, 0.96], [0.92, 0.94, 0.95]],
  /** Gramíneas: verde na chuva, latão e linho no frio e na seca. */
  grass: [[0.96, 1.06, 0.9], SAME, [1.18, 1, 0.68], [1.08, 0.96, 0.74]],
  /** Mata do horizonte: metade caducifólia, metade conífera. */
  mixed: [[0.975, 1.04, 0.94], SAME, [1.165, 0.95, 0.73], [0.87, 0.84, 0.785]],
};

const SHADER_GROUPS: Readonly<Record<string, SeasonGroup | 'foliage'>> = {
  covenantGrass: 'grass',
  covenantHorizonTree: 'mixed',
  covenantFoliage: 'foliage',
  covenantRegionTree: 'foliage',
};

/**
 * Pelo nome do modelo e do material das copas; o resto das copas é caducifólia. As árvores
 * procedurais (`arvore-proc-`) fazem a própria estação no shader (folha que amarela e cai).
 */
const FOLIAGE_NAME_GROUPS: readonly (readonly [RegExp, SeasonGroup | null])[] = [
  [/twistedtree/i, null],
  [/^arvore-proc-/, null],
  [/pinheiro|leaves_pine|araucaria/i, 'evergreen'],
  [/ipe-/i, 'ipe'],
  [/grass/i, 'grass'],
];

/** Grupo de planta de um material próprio; nulo para os que não mudam com a estação. */
export function seasonGroupFor(shaderPath: unknown, materialName: string): SeasonGroup | null {
  const byShader = typeof shaderPath === 'string' ? SHADER_GROUPS[shaderPath] : undefined;
  if (byShader !== 'foliage') return byShader ?? null;
  const match = FOLIAGE_NAME_GROUPS.find(([pattern]) => pattern.test(materialName));
  return match ? match[1] : 'broadleaf';
}

/** Tom do grupo pela mistura de estações (soma ponderada das quatro colunas). */
export function seasonTint(group: SeasonGroup, weights: SeasonWeights): Rgb {
  const row = SEASON_TINTS[group];
  const out = [0, 0, 0];
  TEMPERATE_SEASONS.forEach((season, column) => {
    const color = row[column] ?? SAME;
    const weight = weights[season];
    for (let channel = 0; channel < out.length; channel += 1) {
      out[channel] = (out[channel] ?? 0) + (color[channel] ?? 1) * weight;
    }
  });
  return [out[0] ?? 1, out[1] ?? 1, out[2] ?? 1];
}

export const SEASON_TRACKER = {
  /** A estação muda em semanas; recalcular a cada minuto sobra. */
  REFRESH_MS: 60_000,
} as const;

export interface SeasonTracker {
  /** Pesos de estação no ponto; recalcula no máximo uma vez por minuto ou com chuva nova. */
  readonly update: (
    latDeg: number,
    nowMs: number,
    climate: WorldWeatherClimate | null,
  ) => SeasonWeights;
}

export function createSeasonTracker(): SeasonTracker {
  let weights: SeasonWeights | null = null;
  let tropical: TropicalSeason | null = null;
  let lastMs = Number.NEGATIVE_INFINITY;
  let lastRain: number | null = null;
  return {
    update: (latDeg, nowMs, climate) => {
      const rain = climate?.rain30dMm ?? null;
      if (weights && rain === lastRain && Math.abs(nowMs - lastMs) < SEASON_TRACKER.REFRESH_MS) {
        return weights;
      }
      const state = worldSeasonAt(latDeg, nowMs, rain ?? undefined, tropical ?? undefined);
      lastMs = nowMs;
      lastRain = rain;
      tropical = state.tropical;
      weights = state.colorWeights;
      return weights;
    },
  };
}
