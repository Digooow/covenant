import { type WorldMapLayout, sampleBiomeWeights } from '@covenant/shared';
import { BIOME_ECOLOGY } from './world-biome-catalog.model';
import { groveMaskAt, sharpenBiomeWeights, territoryBiome } from './world-biome-ecology.model';
import { GrowableFloat32 } from './world-float-buffer.util';
import { type ChunkKey, tileHash } from './world-hex-chunk.model';
import data from './world-horizon-forest.data.json';
import { chunkOrigin } from './world-terrain-surface.model';
import { type FarTerrainLevel, worldChunkSize } from './world-view-profile.model';

export interface FarImpostorBatch {
  readonly matrices: Float32Array;
  readonly meta: Float32Array;
  readonly count: number;
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

interface BuildAcc {
  readonly matrices: GrowableFloat32;
  readonly meta: GrowableFloat32;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

interface ImpostorBand {
  readonly samples: number;
  readonly scaleMin: number;
  readonly scaleSpan: number;
  readonly skipCovered: boolean;
}

function impostorBandFor(tileChunks: number): ImpostorBand {
  const r = data.rules;
  if (tileChunks > 16) {
    return {
      samples: r.MACRO_SAMPLES,
      scaleMin: r.MACRO_SCALE_MIN,
      scaleSpan: r.MACRO_SCALE_SPAN,
      skipCovered: true,
    };
  }
  if (tileChunks > 4) {
    return {
      samples: r.WIDE_SAMPLES,
      scaleMin: r.WIDE_SCALE_MIN,
      scaleSpan: r.WIDE_SCALE_SPAN,
      skipCovered: true,
    };
  }
  return {
    samples: r.NEAR_SAMPLES,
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

const TREE_POOL = data.treeWeights.flatMap(([cell, w]) =>
  Array.from({ length: w ?? 0 }, () => cell ?? 0),
);
const CELL_MAP = new Map(data.species.map((s) => [s.cell, s]));
const INV_GRID = 1 / data.grid;
const SPAN = INV_GRID - data.rules.CELL_UV_PAD * 2;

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

function growBounds(acc: BuildAcc, x: number, y: number, z: number, w: number, h: number): void {
  acc.minX = Math.min(acc.minX, x - w);
  acc.maxX = Math.max(acc.maxX, x + w);
  acc.minY = Math.min(acc.minY, y - 1);
  acc.maxY = Math.max(acc.maxY, y + h);
  acc.minZ = Math.min(acc.minZ, z - w);
  acc.maxZ = Math.max(acc.maxZ, z + w);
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
  const bw = sharpenBiomeWeights(sampleBiomeWeights(spec.layout, { x, z }));
  const biome = territoryBiome(spec.layout, { x, z }, bw);
  const eco = BIOME_ECOLOGY[biome];
  let treeChance = 0;
  let pineChance = 0;
  for (const [k, c] of eco.props) {
    if (k === 'tree' || k === 'pine') treeChance += c;
    if (k === 'pine') pineChance += c;
  }
  if (treeChance <= 0) return;
  const grove = groveMaskAt(spec.layout, { x, z }, eco.groves);
  if (tileHash(sx, sz, 71 + salt) >= Math.min(1, treeChance * eco.propRolls * grove * bw[biome])) {
    return;
  }
  const isPine = pineChance > 0 && tileHash(sx, sz, 97 + salt) < pineChance / treeChance;
  const cell = isPine
    ? data.pineCell
    : (TREE_POOL[Math.floor(tileHash(sx, sz, 113 + salt) * TREE_POOL.length)] ?? 0);
  const sp = CELL_MAP.get(cell) ?? data.species[0];
  if (!sp) return;
  const scaleMin = spec.band.scaleMin;
  const scaleSpan = spec.band.scaleSpan;
  const h = sp.heightM * sp.cellScale * (scaleMin + scaleSpan * tileHash(sx, sz, 131 + salt));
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
  growBounds(acc, x, y, z, w, h);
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
  const band = impostorBandFor(tileChunks);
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
    minX: Infinity,
    minY: Infinity,
    minZ: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
    maxZ: -Infinity,
  };
  for (let row = 0; row < cells; row += 1) {
    for (let col = 0; col < cells; col += 1) {
      if (band.skipCovered && openMask[row * cells + col] !== 1) continue;
      for (let i = 0; i < band.samples; i += 1) pushTree(acc, spec, col, row, i);
    }
  }
  const count = acc.meta.length / 4;
  if (count === 0) return null;
  return {
    matrices: acc.matrices.toExactFloat32Array(),
    meta: acc.meta.toExactFloat32Array(),
    count,
    min: [acc.minX, acc.minY, acc.minZ],
    max: [acc.maxX, acc.maxY, acc.maxZ],
  };
}
