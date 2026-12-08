import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, worldPeriod } from './world-map-layout';

const NOISE_HASH = { I: 374_761_393, J: 668_265_263, MIX: 1_274_126_177, RANGE: 4_294_967_296 };

function latticeValue(i: number, j: number, salt: number): number {
  let state = (Math.imul(i, NOISE_HASH.I) ^ Math.imul(j, NOISE_HASH.J) ^ salt) >>> 0;
  state = Math.imul(state ^ (state >>> 13), NOISE_HASH.MIX) >>> 0;
  return ((state ^ (state >>> 16)) >>> 0) / NOISE_HASH.RANGE;
}

export function fade(t: number): number {
  return t * t * (3 - 2 * t);
}

export function wrapCell(index: number, cells: number): number {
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

export function isolineDistance(
  field: (point: PlanarPoint) => number,
  point: PlanarPoint,
  probeM: number,
): number {
  const value = field(point);
  const dx =
    (field({ x: point.x + probeM, z: point.z }) - field({ x: point.x - probeM, z: point.z })) /
    (2 * probeM);
  const dz =
    (field({ x: point.x, z: point.z + probeM }) - field({ x: point.x, z: point.z - probeM })) /
    (2 * probeM);
  return Math.abs(value) / Math.max(Math.hypot(dx, dz), Number.EPSILON);
}
