import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, worldPeriod, wrappedPlanarDelta } from './world-map-layout';
import { sampleNaturalHeight, worldSpawnSite } from './world-terrain-field';

type NoiseOctave = readonly [cellM: number, amplitudeM: number, salt: number];

const DETAIL_OCTAVES: readonly NoiseOctave[] = [
  [48, 1.1, 101],
  [19, 0.38, 211],
  [7, 0.12, 307],
];

export const WORLD_SURFACE_SHAPE = {
  PLAZA_BLEND_M: 9,
  DETAIL_FADE_IN_M: 1.5,
  PATCH_CELL_M: 23,
  PATCH_SALT: 401,
} as const;

const NOISE_HASH = { I: 374_761_393, J: 668_265_263, MIX: 1_274_126_177, RANGE: 4_294_967_296 };

function latticeValue(i: number, j: number, salt: number): number {
  let state = (Math.imul(i, NOISE_HASH.I) ^ Math.imul(j, NOISE_HASH.J) ^ salt) >>> 0;
  state = Math.imul(state ^ (state >>> 13), NOISE_HASH.MIX) >>> 0;
  return ((state ^ (state >>> 16)) >>> 0) / NOISE_HASH.RANGE;
}

function fade(t: number): number {
  return t * t * (3 - 2 * t);
}

function wrapCell(index: number, cells: number): number {
  return ((index % cells) + cells) % cells;
}

export function periodicValueNoise(
  layout: WorldMapLayout,
  point: PlanarPoint,
  cellM: number,
  salt: number,
): number {
  const period = worldPeriod(layout);
  const cellsX = Math.max(1, Math.round(period.x / cellM));
  const cellsZ = Math.max(1, Math.round(period.z / cellM));
  const gx = (point.x / period.x) * cellsX;
  const gz = (point.z / period.z) * cellsZ;
  const i0 = Math.floor(gx);
  const j0 = Math.floor(gz);
  const tx = fade(gx - i0);
  const tz = fade(gz - j0);
  const at = (i: number, j: number) => latticeValue(wrapCell(i, cellsX), wrapCell(j, cellsZ), salt);
  const top = at(i0, j0) + (at(i0 + 1, j0) - at(i0, j0)) * tx;
  const bottom = at(i0, j0 + 1) + (at(i0 + 1, j0 + 1) - at(i0, j0 + 1)) * tx;
  return top + (bottom - top) * tz;
}

function detailRelief(layout: WorldMapLayout, point: PlanarPoint): number {
  return DETAIL_OCTAVES.reduce(
    (sum, [cellM, amplitudeM, salt]) =>
      sum + (periodicValueNoise(layout, point, cellM, salt) - 0.5) * 2 * amplitudeM,
    0,
  );
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function sampleSurfaceHeight(layout: WorldMapLayout, point: PlanarPoint): number {
  const natural = sampleNaturalHeight(layout, point);
  const landWeight = clamp01(natural / WORLD_SURFACE_SHAPE.DETAIL_FADE_IN_M);
  const shaped =
    natural + Math.max(-natural * landWeight, detailRelief(layout, point)) * landWeight;
  const site = worldSpawnSite(layout);
  const delta = wrappedPlanarDelta(layout, site.center, point);
  const distance = Math.hypot(delta.x, delta.z) - layout.plazaRadiusM;
  const plazaWeight = 1 - fade(clamp01(distance / WORLD_SURFACE_SHAPE.PLAZA_BLEND_M));
  return shaped + (site.height - shaped) * plazaWeight;
}

export function surfacePatchNoise(layout: WorldMapLayout, point: PlanarPoint): number {
  return periodicValueNoise(
    layout,
    point,
    WORLD_SURFACE_SHAPE.PATCH_CELL_M,
    WORLD_SURFACE_SHAPE.PATCH_SALT,
  );
}
