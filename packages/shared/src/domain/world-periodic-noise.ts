import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, worldPeriod } from './world-map-layout';

const NOISE_HASH = { I: 374_761_393, J: 668_265_263, MIX: 1_274_126_177, RANGE: 4_294_967_296 };

export function latticeValue(i: number, j: number, salt: number): number {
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
  const x0 = wrapCell(i0, cellsX);
  const x1 = x0 + 1 < cellsX ? x0 + 1 : 0;
  const z0 = wrapCell(j0, cellsZ);
  const z1 = z0 + 1 < cellsZ ? z0 + 1 : 0;
  const n00 = latticeValue(x0, z0, salt);
  const n10 = latticeValue(x1, z0, salt);
  const n01 = latticeValue(x0, z1, salt);
  const n11 = latticeValue(x1, z1, salt);
  const top = n00 + (n10 - n00) * tx;
  const bottom = n01 + (n11 - n01) * tx;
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
