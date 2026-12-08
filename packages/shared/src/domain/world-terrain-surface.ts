import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, wrappedPlanarDelta } from './world-map-layout';
import { fade, periodicValueNoise } from './world-periodic-noise';
import { applyBiomeRelief } from './world-relief-field';
import { sampleNaturalHeight, worldSpawnSite } from './world-terrain-field';

export { periodicValueNoise } from './world-periodic-noise';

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
  const detailed =
    natural + Math.max(-natural * landWeight, detailRelief(layout, point)) * landWeight;
  const shaped = detailed + (applyBiomeRelief(layout, point, detailed) - detailed) * landWeight;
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

export function sampleSurfaceGround(layout: WorldMapLayout, x: number, z: number): number {
  return sampleSurfaceHeight(layout, { x, z });
}
