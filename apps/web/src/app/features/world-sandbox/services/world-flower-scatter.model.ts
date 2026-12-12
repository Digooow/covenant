import { type BatchWriter, type CellContext, cellCount, jitter } from './world-grass-batch.model';
import { coverNoise } from './world-ground-cover.model';
import { FLOWER_SPECIES, type FlowerSpecies } from './world-flower-geometry.model';

type Rgb = readonly [number, number, number];

const WHITE: Rgb = [1, 1, 1];

export const FLOWER_PALETTES: Readonly<Record<FlowerSpecies, readonly Rgb[]>> = {
  denteDeLeao: [
    [1, 0.8, 0.12],
    [1, 0.88, 0.25],
  ],
  denteDeLeaoSemente: [WHITE],
  margarida: [WHITE],
  papoula: [
    [0.92, 0.16, 0.1],
    [0.98, 0.42, 0.1],
  ],
  espigaRoxa: [
    [0.6, 0.32, 0.86],
    [0.88, 0.42, 0.72],
    [0.42, 0.48, 0.96],
  ],
  florSilvestre: [
    [0.95, 0.32, 0.22],
    [0.98, 0.95, 0.88],
    [1, 0.82, 0.25],
    [0.55, 0.65, 1],
    [0.95, 0.55, 0.75],
  ],
  trevo: [WHITE],
  tanchagem: [WHITE],
};

const WEED_POOL: readonly FlowerSpecies[] = [
  'denteDeLeao',
  'denteDeLeaoSemente',
  'margarida',
  'trevo',
  'tanchagem',
  'trevo',
];
const BLOOM_POOL: readonly FlowerSpecies[] = [
  'denteDeLeao',
  'margarida',
  'papoula',
  'espigaRoxa',
  'florSilvestre',
  'florSilvestre',
  'espigaRoxa',
];

export const FLOWER_RULES = {
  WEED_BASELINE: 0.14,
  SCALE_MIN: 1.25,
  SCALE_SPAN: 0.75,
  FAR_SCALE: 1.4,
  PATCH_M: 6,
  PATCH_LOYALTY: 0.7,
  SINK_M: 0.02,
} as const;

function pickFrom<T>(pool: readonly T[], unit: number): T | undefined {
  return pool[Math.min(pool.length - 1, Math.floor(unit * pool.length))];
}

export function pickSpecies(x: number, z: number, weedShare: number): FlowerSpecies {
  const pool = coverNoise(x, z, 13) < weedShare ? WEED_POOL : BLOOM_POOL;
  const patch = coverNoise(
    Math.floor(x / FLOWER_RULES.PATCH_M),
    Math.floor(z / FLOWER_RULES.PATCH_M),
    pool === WEED_POOL ? 5 : 4,
  );
  const unit = coverNoise(x, z, 11) < FLOWER_RULES.PATCH_LOYALTY ? patch : coverNoise(x, z, 12);
  return pickFrom(pool, unit) ?? 'florSilvestre';
}

export function scatterFlowers(cell: CellContext, out: BatchWriter, far: boolean): void {
  const { cover } = cell;
  const bloom = Math.min(1, cover.flowers);
  const share = (bloom + FLOWER_RULES.WEED_BASELINE) * Math.min(1, cover.lush);
  const weedShare = FLOWER_RULES.WEED_BASELINE / (bloom + FLOWER_RULES.WEED_BASELINE);
  const count = cellCount(cell, cell.profile.flowersPerM2, share);
  for (let i = 0; i < count; i += 1) {
    const spot = jitter(cell, i, 30);
    if (!spot) continue;
    const [x, z] = spot;
    const species = pickSpecies(x, z, weedShare);
    const scale =
      (FLOWER_RULES.SCALE_MIN + coverNoise(x, z, 32) * FLOWER_RULES.SCALE_SPAN) *
      (far ? FLOWER_RULES.FAR_SCALE : 1);
    out.add(
      x,
      cell.grid.at(x, z) - FLOWER_RULES.SINK_M,
      z,
      coverNoise(x, z, i) * Math.PI * 2,
      scale,
      scale,
    );
    const [r, g, b] = pickFrom(FLOWER_PALETTES[species], coverNoise(x, z, 14)) ?? WHITE;
    out.tint(r, g, b, FLOWER_SPECIES.indexOf(species));
  }
}
