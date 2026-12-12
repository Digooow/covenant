import { type PlanarPoint } from './world-hex-grid';
import { type WorldPlanarPoint, type WorldVector3 } from '../schemas/world-sync.schemas';
import { type WorldMapLayout, wrapPosition } from './world-map-layout';
import { clampToWorldBounds } from './world-movement-rules';
import { sampleNaturalHeight } from './world-terrain-field';
import { sampleSurfaceHeight } from './world-terrain-surface';
import {
  type BiomeWeights,
  WORLD_BIOMES,
  type WorldBiome,
  dominantBiome,
  sampleBiomeWeights,
  sampleTrailWeight,
} from './world-biome-field';

export type AtlasMapColor = readonly [red: number, green: number, blue: number];

export const ATLAS_MAP_BIOME_COLORS: Readonly<Record<WorldBiome, AtlasMapColor>> = {
  campo: [126, 176, 84],
  campoFlorido: [214, 150, 196],
  floresta: [30, 78, 40],
  bosque: [78, 130, 64],
  planicie: [182, 196, 112],
  capimAlto: [196, 170, 76],
  pantano: [70, 96, 74],
  pedreira: [132, 128, 122],
  deserto: [228, 200, 140],
  vulcanico: [70, 52, 52],
};

export const WORLD_BIOME_LABELS: Readonly<Record<WorldBiome, string>> = {
  campo: 'Campo',
  campoFlorido: 'Campo florido',
  floresta: 'Floresta fechada',
  bosque: 'Bosque',
  planicie: 'Planície',
  capimAlto: 'Capim alto',
  pantano: 'Pântano',
  pedreira: 'Pedreira',
  deserto: 'Deserto',
  vulcanico: 'Terra vulcânica',
};

export const ATLAS_MAP_WATER_COLOR: AtlasMapColor = [64, 132, 168];
export const ATLAS_MAP_TRAIL_COLOR: AtlasMapColor = [150, 96, 52];
export const ATLAS_MAP_WATER_LABEL = 'Mar raso';

export const ATLAS_MAP_SHADING = {
  LIGHT: [-0.6, 0.55, 0.6],
  STRENGTH: 0.9,
  TRAIL_MAX_METRES_PER_PIXEL: 4,
  CHANNEL_MAX: 255,
} as const;

export type AtlasMapTerrain =
  { readonly kind: 'water' } | { readonly kind: 'land'; readonly biome: WorldBiome };

function blendBiomeColor(weights: BiomeWeights): AtlasMapColor {
  const channel = (index: 0 | 1 | 2) =>
    WORLD_BIOMES.reduce(
      (sum, biome) => sum + weights[biome] * ATLAS_MAP_BIOME_COLORS[biome][index],
      0,
    );
  return [channel(0), channel(1), channel(2)];
}

function hillShade(
  layout: WorldMapLayout,
  point: PlanarPoint,
  metresPerPixel: number,
): { readonly height: number; readonly shade: number } {
  const step = Math.max(1, metresPerPixel);
  const height = sampleSurfaceHeight(layout, point);
  const east = sampleSurfaceHeight(layout, { x: point.x + step, z: point.z });
  const north = sampleSurfaceHeight(layout, { x: point.x, z: point.z + step });
  const nx = -(east - height) / step;
  const nz = -(north - height) / step;
  const [lightX, lightY, lightZ] = ATLAS_MAP_SHADING.LIGHT;
  const lit = (nx * lightX + lightY + nz * lightZ) / Math.hypot(nx, 1, nz);
  return { height, shade: 1 + (lit - lightY) * ATLAS_MAP_SHADING.STRENGTH };
}

function clampChannel(value: number): number {
  return Math.min(ATLAS_MAP_SHADING.CHANNEL_MAX, Math.max(0, Math.round(value)));
}

export function sampleAtlasMapColor(
  layout: WorldMapLayout,
  point: PlanarPoint,
  metresPerPixel: number,
): AtlasMapColor {
  if (sampleNaturalHeight(layout, point) <= layout.waterLevelM) return ATLAS_MAP_WATER_COLOR;
  const { height, shade } = hillShade(layout, point, metresPerPixel);
  if (height <= layout.waterLevelM) return ATLAS_MAP_WATER_COLOR;
  const weights = sampleBiomeWeights(layout, point);
  const shaded = blendBiomeColor(weights).map((value) => value * shade);
  const trail =
    metresPerPixel <= ATLAS_MAP_SHADING.TRAIL_MAX_METRES_PER_PIXEL
      ? sampleTrailWeight(layout, point, weights)
      : 0;
  const [red, green, blue] = shaded.map((value, index) =>
    clampChannel(value + ((ATLAS_MAP_TRAIL_COLOR[index] ?? value) - value) * trail),
  );
  return [red ?? 0, green ?? 0, blue ?? 0];
}

export function describeAtlasTerrain(layout: WorldMapLayout, point: PlanarPoint): AtlasMapTerrain {
  if (sampleSurfaceHeight(layout, point) <= layout.waterLevelM) return { kind: 'water' };
  return { kind: 'land', biome: dominantBiome(sampleBiomeWeights(layout, point)) };
}

export function atlasTerrainLabel(terrain: AtlasMapTerrain): string {
  return terrain.kind === 'water' ? ATLAS_MAP_WATER_LABEL : WORLD_BIOME_LABELS[terrain.biome];
}

export function resolveTeleportLanding(
  layout: WorldMapLayout,
  target: WorldPlanarPoint,
): WorldVector3 {
  const wrapped = wrapPosition(layout, { x: target.x, y: 0, z: target.z });
  return clampToWorldBounds({
    ...wrapped,
    y: sampleSurfaceHeight(layout, { x: wrapped.x, z: wrapped.z }),
  });
}
