import { type WorldMapLayout, sampleBiomeWeights } from '@covenant/shared';
import { BIOME_ECOLOGY } from './world-biome-catalog.model';
import { groveMaskAt, sharpenBiomeWeights, territoryBiome } from './world-biome-ecology.model';
import { GrowableFloat32 } from './world-float-buffer.util';
import { type ChunkKey, chunkKeyAt, tileHash } from './world-hex-chunk.model';
import data from './world-horizon-forest.data.json';
import {
  type BuildAcc,
  INV_GRID,
  SPAN,
  growBounds,
  pushOwner,
} from './world-horizon-impostor-acc.util';
import { pushRealTiles } from './world-horizon-real-trees.model';
import { WORLD_SCENERY_RULES, groundFitsKind } from './world-scenery.model';
import { TREE_MODEL_KEYS, modelHeightM, standTreeAt } from './world-tree-species.model';
import { chunkOrigin } from './world-terrain-surface.model';
import { type FarTerrainLevel, worldChunkSize } from './world-view-profile.model';

export interface FarImpostorBatch {
  readonly matrices: Float32Array;
  readonly meta: Float32Array;
  /** Pedaço dono de cada cartaz (cx, cz, 0, 0): some quando a árvore de verdade dele aparece. */
  readonly chunks: Float32Array;
  readonly count: number;
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

interface ImpostorBand {
  readonly samples: number;
  readonly scaleMin: number;
  readonly scaleSpan: number;
  readonly skipCovered: boolean;
}

/**
 * Os sorteios por célula foram calibrados numa malha de referência; com malha
 * mais fina (detalhe máximo), cada célula sorteia menos e a floresta fica igual.
 */
function samplesFor(base: number, refCells: number, cells: number): number {
  return Math.max(1, Math.round(base * (refCells / cells) ** 2));
}

function impostorBandFor(tileChunks: number, cells: number): ImpostorBand {
  const r = data.rules;
  if (tileChunks > 16) {
    return {
      samples: samplesFor(r.MACRO_SAMPLES, r.MACRO_REF_CELLS, cells),
      scaleMin: r.MACRO_SCALE_MIN,
      scaleSpan: r.MACRO_SCALE_SPAN,
      skipCovered: true,
    };
  }
  if (tileChunks > 4) {
    return {
      samples: samplesFor(r.WIDE_SAMPLES, r.WIDE_REF_CELLS, cells),
      scaleMin: r.WIDE_SCALE_MIN,
      scaleSpan: r.WIDE_SCALE_SPAN,
      skipCovered: true,
    };
  }
  return {
    samples: samplesFor(r.NEAR_SAMPLES, r.NEAR_REF_CELLS, cells),
    scaleMin: r.NEAR_SCALE_MIN,
    scaleSpan: r.NEAR_SCALE_SPAN,
    skipCovered: false,
  };
}

interface CellSpec {
  readonly layout: WorldMapLayout;
  readonly positions: Float32Array;
  readonly originX: number;
  readonly originZ: number;
  readonly stepX: number;
  readonly stepZ: number;
  readonly cells: number;
  readonly band: ImpostorBand;
  readonly baseSx: number;
  readonly baseSz: number;
}

const SPECIES_BY_KEY = new Map(data.species.map((sp) => [sp.key, sp]));
const TREE_VARIANTS = WORLD_SCENERY_RULES.VARIANT_COUNT;
const NEAR_BAND_MID = data.rules.NEAR_SCALE_MIN + data.rules.NEAR_SCALE_SPAN * 0.5;

function heightAt(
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

function pushTree(acc: BuildAcc, spec: CellSpec, col: number, row: number, idx: number): void {
  const r = data.rules;
  const sx = spec.baseSx + col;
  const sz = spec.baseSz + row;
  const salt = idx * 17;
  const u = tileHash(sx, sz, 19 + salt);
  const v = tileHash(sx, sz, 31 + salt);
  const x = spec.originX + (col + u) * spec.stepX;
  const z = spec.originZ + (row + v) * spec.stepZ;
  const y = heightAt(spec.positions, spec.cells, col, row, u, v);
  if (y <= spec.layout.waterLevelM + r.SHORE_MARGIN_M) return;
  const raw = sampleBiomeWeights(spec.layout, { x, z });
  const bw = sharpenBiomeWeights(raw);
  const biome = territoryBiome(spec.layout, { x, z }, bw);
  const eco = BIOME_ECOLOGY[biome];
  let treeChance = 0;
  for (const [k, c] of eco.props) {
    if (k === 'tree' || k === 'pine') treeChance += c;
  }
  if (treeChance <= 0) return;
  const grove = groveMaskAt(spec.layout, { x, z }, eco.groves);
  if (tileHash(sx, sz, 71 + salt) >= Math.min(1, treeChance * eco.propRolls * grove * bw[biome])) {
    return;
  }
  // Mesma espécie e altura do grupo de árvores do lugar (world-tree-species.model.ts): a
  // floresta de longe tem as mesmas manchas da de perto, sem misturar tudo.
  const rolls = [97, 113, 131].map((roll) => tileHash(sx, sz, roll + salt));
  const look = standTreeAt(spec.layout, { x, z }, biome, rolls, TREE_VARIANTS);
  if (!look || !groundFitsKind(spec.layout, { x, z }, look.kind, raw)) return;
  const key =
    look.kind === 'pine' ? 'pinheiro' : TREE_MODEL_KEYS[look.variant % TREE_MODEL_KEYS.length];
  const sp = key ? SPECIES_BY_KEY.get(key) : undefined;
  if (!sp || !key) return;
  const cell = sp.cell;
  const bandBoost = (spec.band.scaleMin + spec.band.scaleSpan * 0.5) / NEAR_BAND_MID;
  const h = modelHeightM(key) * look.scale * sp.cellScale * bandBoost;
  const w = h * sp.aspect;
  const yaw = tileHash(sx, sz, 149 + salt) * Math.PI;
  const cs = Math.cos(yaw);
  const sn = Math.sin(yaw);
  acc.matrices.pushTransformY(x, y, z, cs, sn, w, h);
  const pad = r.CELL_UV_PAD;
  acc.meta.push4(
    (cell % data.grid) * INV_GRID + pad,
    (data.grid - 1 - Math.floor(cell / data.grid)) * INV_GRID + pad,
    SPAN,
    0.9 + 0.2 * tileHash(sx, sz, 163 + salt),
  );
  pushOwner(acc, chunkKeyAt(spec.layout, x, z));
  growBounds(acc, x, y, z, w, h);
}

interface HorizonCover {
  readonly chance: number;
  readonly kind: 'flowers' | 'tallGrass' | 'grass';
  readonly pick: number;
}

const HORIZON_COVER_PICK = {
  tallGrass: 1.1,
  grass: 1.6,
} as const;

/** Chance de touceira de flores, capim alto ou prado do bioma no ponto distante. */
function horizonCoverAt(layout: WorldMapLayout, x: number, z: number): HorizonCover | null {
  const bw = sharpenBiomeWeights(sampleBiomeWeights(layout, { x, z }));
  const biome = territoryBiome(layout, { x, z }, bw);
  const eco = BIOME_ECOLOGY[biome];
  let flowers = 0;
  let tallGrass = 0;
  let grass = 0;
  for (const [kind, odds] of eco.cover) {
    if (kind === 'flowers') flowers += odds;
    else if (kind === 'tallGrass') tallGrass += odds;
    else if (kind === 'grass') grass += odds;
  }
  const flowerChance = Math.min(1, flowers * eco.coverRolls * bw[biome]);
  if (flowerChance > 0) return { chance: flowerChance, kind: 'flowers', pick: -1 };
  const tallChance = Math.min(0.65, tallGrass * eco.coverRolls * bw[biome] * 0.22);
  if (tallChance > 0) {
    return { chance: tallChance, kind: 'tallGrass', pick: HORIZON_COVER_PICK.tallGrass };
  }
  const grassChance = Math.min(0.45, grass * eco.coverRolls * bw[biome] * 0.16);
  if (grassChance > 0)
    return { chance: grassChance, kind: 'grass', pick: HORIZON_COVER_PICK.grass };
  return null;
}

/**
 * Touceira leve para além do limite das plantas de verdade: flores, capim alto dourado ou prado,
 * dando leitura viva até o horizonte sem novos samplers nem draw calls.
 */
function pushFlowers(
  acc: BuildAcc,
  spec: CellSpec,
  cell: { readonly col: number; readonly row: number; readonly cover: HorizonCover },
  idx: number,
): void {
  const { col, row, cover } = cell;
  const r = data.rules;
  const sx = spec.baseSx + col;
  const sz = spec.baseSz + row;
  const salt = 400 + idx * 23;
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
  const scale = spec.band.scaleMin + spec.band.scaleSpan * tileHash(sx, sz, 17 + salt);
  const w = r.FLOWER_WIDTH_M * scale;
  const h = r.FLOWER_HEIGHT_M * scale;
  const yaw = tileHash(sx, sz, 19 + salt) * Math.PI;
  const pick = cover.pick < 0 ? tileHash(sx, sz, 29 + salt) : cover.pick;
  acc.matrices.pushTransformY(x, y, z, Math.cos(yaw), Math.sin(yaw), w, h);
  acc.meta.push4(pick, 0, -1, 0.9 + 0.2 * tileHash(sx, sz, 31 + salt));
  pushOwner(acc, chunkKeyAt(spec.layout, x, z));
  growBounds(acc, x, y, z, w, h);
}

function fillCell(acc: BuildAcc, spec: CellSpec, col: number, row: number): void {
  if (spec.band.skipCovered) {
    // Árvores de verdade com copa que encosta na vizinha ficam bem mais espaçadas (2026-12-26):
    // o cartaz de longe segue a mesma densidade, para a floresta não mudar ao chegar perto.
    const trees = Math.max(1, Math.round(spec.band.samples * data.rules.TREE_SAMPLE_SHARE));
    for (let i = 0; i < trees; i += 1) pushTree(acc, spec, col, row, i);
  }
  const cx = spec.originX + (col + 0.5) * spec.stepX;
  const cz = spec.originZ + (row + 0.5) * spec.stepZ;
  const cover = horizonCoverAt(spec.layout, cx, cz);
  if (!cover) return;
  const tufts = spec.band.samples * data.rules.FLOWER_SAMPLES_SCALE;
  for (let i = 0; i < tufts; i += 1) pushFlowers(acc, spec, { col, row, cover }, i);
}

export function buildFarImpostors(
  layout: WorldMapLayout,
  level: FarTerrainLevel,
  tile: ChunkKey,
  openMask: Uint8Array,
  positions: Float32Array,
): FarImpostorBatch | null {
  const { tileChunks, cells } = level;
  const size = worldChunkSize(layout);
  const origin = chunkOrigin(layout, { cx: tile.cx * tileChunks, cz: tile.cz * tileChunks });
  const band = impostorBandFor(tileChunks, cells);
  const spec: CellSpec = {
    layout,
    positions,
    originX: origin.x,
    originZ: origin.z,
    stepX: (tileChunks * size.x) / cells,
    stepZ: (tileChunks * size.z) / cells,
    cells,
    band,
    baseSx: tile.cx * cells,
    baseSz: tile.cz * cells,
  };
  const acc: BuildAcc = {
    matrices: new GrowableFloat32(1024),
    meta: new GrowableFloat32(256),
    chunks: new GrowableFloat32(256),
    minX: Infinity,
    minY: Infinity,
    minZ: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
    maxZ: -Infinity,
  };
  if (!band.skipCovered) pushRealTiles(acc, layout, tile, tileChunks);
  for (let row = 0; row < cells; row += 1) {
    for (let col = 0; col < cells; col += 1) {
      if (band.skipCovered && openMask[row * cells + col] !== 1) continue;
      fillCell(acc, spec, col, row);
    }
  }
  const count = acc.meta.length / 4;
  if (count === 0) return null;
  return {
    matrices: acc.matrices.toExactFloat32Array(),
    meta: acc.meta.toExactFloat32Array(),
    chunks: acc.chunks.toExactFloat32Array(),
    count,
    min: [acc.minX, acc.minY, acc.minZ],
    max: [acc.maxX, acc.maxY, acc.maxZ],
  };
}
