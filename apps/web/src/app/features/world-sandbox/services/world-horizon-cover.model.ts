import { type WorldMapLayout, sampleBiomeWeights } from '@covenant/shared';
import { BIOME_ECOLOGY } from './world-biome-catalog.model';
import { sharpenBiomeWeights, territoryBiome } from './world-biome-ecology.model';
import { chunkKeyAt, tileHash } from './world-hex-chunk.model';
import data from './world-horizon-forest.data.json';
import { type BuildAcc, growBounds, pushOwner } from './world-horizon-impostor-acc.util';
import { groundFitsKind } from './world-scenery.model';

const FLOWER_MEADOW_MIN_CHANCE = 0.6;
export const MAX_COVER_TILE_CHUNKS = 48;

/** Códigos negativos de `meta.z` para vegetação rasteira de horizonte (0 sampler extra). */
export const COVER_KIND_CODE = {
  flowers: -1,
  grass: -2,
  tallGrass: -3,
  bush: -4,
} as const;

export type HorizonCoverKind = keyof typeof COVER_KIND_CODE;

export interface HorizonCoverSpec {
  readonly kind: HorizonCoverKind;
  readonly chance: number;
  readonly widthM: number;
  readonly heightM: number;
  readonly countScale: number;
}

export interface CoverCellSpec {
  readonly layout: WorldMapLayout;
  readonly positions: Float32Array;
  readonly originX: number;
  readonly originZ: number;
  readonly stepX: number;
  readonly stepZ: number;
  readonly cells: number;
  readonly scaleMin: number;
  readonly scaleSpan: number;
  readonly baseSx: number;
  readonly baseSz: number;
}

const COVER_SPECS = [
  [
    'flowers',
    1,
    FLOWER_MEADOW_MIN_CHANCE,
    data.rules.FLOWER_WIDTH_M,
    data.rules.FLOWER_HEIGHT_M,
    data.rules.FLOWER_SAMPLES_SCALE,
  ],
  ['tallGrass', 0.45, 0.08, 5.4, 2.2, 1.5],
  ['grass', 0.5, 0.08, 4.8, 1.7, 1.4],
  ['bush', 0.55, 0.08, 4.2, 2.1, 0.75],
] as const;

export function horizonCoversAt(
  layout: WorldMapLayout,
  point: { readonly x: number; readonly z: number },
): readonly HorizonCoverSpec[] {
  const bw = sharpenBiomeWeights(sampleBiomeWeights(layout, point));
  const biome = territoryBiome(layout, point, bw);
  const eco = BIOME_ECOLOGY[biome];
  const share = bw[biome];
  const oddsByKind = new Map<HorizonCoverKind, number>();
  for (const [kind, odds] of eco.cover) {
    if (kind === 'flowers' || kind === 'grass' || kind === 'tallGrass' || kind === 'bush') {
      oddsByKind.set(kind, (oddsByKind.get(kind) ?? 0) + odds);
    }
  }
  const result: HorizonCoverSpec[] = [];
  for (const [kind, mult, minChance, widthM, heightM, countScale] of COVER_SPECS) {
    const cap = kind === 'flowers' ? 1 : 0.95;
    const chance = Math.min(cap, (oddsByKind.get(kind) ?? 0) * eco.coverRolls * share * mult);
    if (chance >= minChance) result.push({ kind, chance, widthM, heightM, countScale });
  }
  return result;
}

export function heightAt(
  pos: Float32Array,
  cells: number,
  col: number,
  row: number,
  u: number,
  v: number,
) {
  const s = cells + 1;
  const h = (c: number, r: number) => pos[(r * s + c) * 3 + 1] ?? 0;
  const top = h(col, row) * (1 - u) + h(col + 1, row) * u;
  const bot = h(col, row + 1) * (1 - u) + h(col + 1, row + 1) * u;
  return top * (1 - v) + bot * v;
}

/**
 * Silhuetas leves de vegetação (flores de campo florido, tufos de grama, capim alto dourado e
 * arbustos) que mantêm todos os biomas cobertos até o horizonte sem pontinhos soltos.
 */
export function pushCoverTuft(
  acc: BuildAcc,
  spec: CoverCellSpec,
  cell: { readonly col: number; readonly row: number; readonly cover: HorizonCoverSpec },
  idx: number,
  saltBase: number,
): void {
  const { col, row, cover } = cell;
  const r = data.rules;
  const sx = spec.baseSx + col;
  const sz = spec.baseSz + row;
  const salt = saltBase + idx * 23;
  const u = tileHash(sx, sz, 7 + salt);
  const v = tileHash(sx, sz, 11 + salt);
  const x = spec.originX + (col + u) * spec.stepX;
  const z = spec.originZ + (row + v) * spec.stepZ;
  if (tileHash(sx, sz, 13 + salt) >= cover.chance) return;
  const y = heightAt(spec.positions, spec.cells, col, row, u, v);
  if (y <= spec.layout.waterLevelM + r.SHORE_MARGIN_M) return;
  if (
    !groundFitsKind(spec.layout, { x, z }, cover.kind, sampleBiomeWeights(spec.layout, { x, z }))
  ) {
    return;
  }
  const cellBoost = cover.kind === 'flowers' ? 1 : Math.min(3.4, Math.max(1, spec.stepX / 16));
  const scale = (spec.scaleMin + spec.scaleSpan * tileHash(sx, sz, 17 + salt)) * cellBoost;
  const w = cover.widthM * scale;
  const h = cover.heightM * scale;
  const yaw = tileHash(sx, sz, 19 + salt) * Math.PI;
  acc.matrices.pushTransformY(x, y, z, Math.cos(yaw), Math.sin(yaw), w, h);
  acc.meta.push4(
    tileHash(sx, sz, 29 + salt),
    0,
    COVER_KIND_CODE[cover.kind],
    0.88 + 0.24 * tileHash(sx, sz, 31 + salt),
  );
  pushOwner(acc, chunkKeyAt(spec.layout, x, z));
  growBounds(acc, x, y, z, w, h);
}
