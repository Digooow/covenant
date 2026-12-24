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
  const rest = index % cells;
  return rest < 0 ? rest + cells : rest;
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

/**
 * Ruído de valor numa grade girada: a grade gira pela matriz inteira [[a, b], [−b, a]] sobre a
 * volta do mapa, então continua emendando nas bordas, mas as cristas deixam de seguir os eixos
 * (sem serras retas em xadrez). `twist` = [a, b]; [1, 0] é a grade reta.
 */
export function rotatedValueNoise(
  layout: WorldMapLayout,
  point: PlanarPoint,
  cellM: number,
  salt: number,
  twist: readonly [number, number] = [1, 0],
): number {
  const period = worldPeriod(layout);
  const [a, b] = twist;
  const cells = Math.max(1, Math.round(period.z / cellM / Math.sqrt(a * a + b * b)));
  const nx = point.x / period.x;
  const nz = point.z / period.z;
  const gu = (a * nx + b * nz) * cells;
  const gv = (a * nz - b * nx) * cells;
  const i0 = Math.floor(gu);
  const j0 = Math.floor(gv);
  const tu = fade(gu - i0);
  const tv = fade(gv - j0);
  const u0 = wrapCell(i0, cells);
  const u1 = u0 + 1 < cells ? u0 + 1 : 0;
  const v0 = wrapCell(j0, cells);
  const v1 = v0 + 1 < cells ? v0 + 1 : 0;
  const top =
    latticeValue(u0, v0, salt) + (latticeValue(u1, v0, salt) - latticeValue(u0, v0, salt)) * tu;
  const bottom =
    latticeValue(u0, v1, salt) + (latticeValue(u1, v1, salt) - latticeValue(u0, v1, salt)) * tu;
  return top + (bottom - top) * tv;
}
