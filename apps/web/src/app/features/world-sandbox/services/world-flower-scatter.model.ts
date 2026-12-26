import { toNum3, toUnionKeyed } from './world-data-tuple.util';
import { type BatchWriter, type CellContext, cellCount, jitter } from './world-grass-batch.model';
import { coverNoise } from './world-ground-cover.model';
import { FLOWER_SPECIES, type FlowerSpecies } from './world-flower-species.model';
import flowerData from './world-flower-scatter.data.json';

type Rgb = readonly [number, number, number];
const WHITE: Rgb = [1, 1, 1];
const RAW_PALETTES: Readonly<Record<FlowerSpecies, readonly (readonly number[])[]>> =
  flowerData.palettes;
export const FLOWER_PALETTES: Readonly<Record<FlowerSpecies, readonly Rgb[]>> = toUnionKeyed(
  FLOWER_SPECIES,
  (species) => RAW_PALETTES[species].map((entry) => toNum3(entry)),
);
const WEED_POOL = flowerData.weedPool as readonly FlowerSpecies[];
const BLOOM_POOL = flowerData.bloomPool as readonly FlowerSpecies[];
const FLOWER_RULES = flowerData.rules;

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
