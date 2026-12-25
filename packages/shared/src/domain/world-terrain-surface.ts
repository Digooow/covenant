import { type BiomeWeights, sampleBiomeWeights } from './world-biome-field';
import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, wrappedPlanarDelta } from './world-map-layout';
import { fade, periodicValueNoise } from './world-periodic-noise';
import { sampleMacroRelief } from './world-macro-relief';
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
  let sum = 0;
  for (const [cellM, amplitudeM, salt] of DETAIL_OCTAVES) {
    sum += (periodicValueNoise(layout, point, cellM, salt) - 0.5) * 2 * amplitudeM;
  }
  return sum;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function sampleSurfaceHeight(
  layout: WorldMapLayout,
  point: PlanarPoint,
  biomes?: BiomeWeights,
): number {
  const site = worldSpawnSite(layout);
  const delta = wrappedPlanarDelta(layout, site.center, point);
  const distance = Math.hypot(delta.x, delta.z) - layout.plazaRadiusM;
  const plazaWeight = 1 - fade(clamp01(distance / WORLD_SURFACE_SHAPE.PLAZA_BLEND_M));
  if (plazaWeight >= 1) return site.height;

  const natural = sampleNaturalHeight(layout, point);
  const landWeight = clamp01(natural / WORLD_SURFACE_SHAPE.DETAIL_FADE_IN_M);
  const detailed =
    landWeight > 0
      ? natural + Math.max(-natural * landWeight, detailRelief(layout, point)) * landWeight
      : natural;
  const weights = landWeight > 0 ? (biomes ?? sampleBiomeWeights(layout, point)) : undefined;
  const shaped = weights
    ? detailed +
      (applyBiomeRelief(layout, point, detailed, weights) - detailed) * landWeight +
      sampleMacroRelief(layout, point)
    : detailed;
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
