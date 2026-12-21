import {
  type HardwareTier,
  type WorldMapLayout,
  hexColumnSpacing,
  hexRowSpacing,
} from '@covenant/shared';

export interface FarTerrainLevel {
  readonly tileChunks: number;
  readonly cells: number;
  readonly radiusTiles: number;
}

export interface WorldViewProfile {
  readonly levels: readonly FarTerrainLevel[];
}

export interface WorldViewDistances {
  readonly reachM: number;
  readonly fogStartM: number;
  readonly fogEndM: number;
  readonly cameraMaxZ: number;
  readonly skyDomeDiameterM: number;
}

const NEAR_LEVEL: FarTerrainLevel = { tileChunks: 4, cells: 16, radiusTiles: 3 };
const WIDE_LEVEL: FarTerrainLevel = { tileChunks: 16, cells: 16, radiusTiles: 2 };
/** Macro-malha planetária (~10 km × 10 km): 48 chunks é múltiplo exato de 16 e 4 (sem emendas). */
const MACRO_LEVEL: FarTerrainLevel = { tileChunks: 48, cells: 24, radiusTiles: 2 };

export const WORLD_VIEW_PROFILES: Readonly<Record<HardwareTier, WorldViewProfile>> = {
  lite: {
    levels: [
      { ...NEAR_LEVEL, radiusTiles: 2 },
      { tileChunks: 16, cells: 8, radiusTiles: 1 },
      { ...MACRO_LEVEL, cells: 12 },
    ],
  },
  balanced: { levels: [NEAR_LEVEL, WIDE_LEVEL, MACRO_LEVEL] },
  ultra: {
    levels: [{ ...NEAR_LEVEL, radiusTiles: 4 }, { ...WIDE_LEVEL, radiusTiles: 3 }, MACRO_LEVEL],
  },
};

export const WATER_SUBDIVISIONS: Readonly<Record<HardwareTier, number>> = {
  lite: 48,
  balanced: 64,
  ultra: 80,
};

export const FAR_TERRAIN_RULES = {
  SKIRT_DEPTH_M: 3,
  FOG_START_SHARE: 0.62,
  CAMERA_REACH_SHARE: 1.6,
  SKY_DOME_SHARE: 0.92,
} as const;

export function worldChunkSize(layout: WorldMapLayout): { readonly x: number; readonly z: number } {
  return {
    x: layout.chunkHexes * hexColumnSpacing(layout.hexRadiusM),
    z: layout.chunkHexes * hexRowSpacing(layout.hexRadiusM),
  };
}

export function worldViewDistances(
  layout: WorldMapLayout,
  profile: WorldViewProfile,
): WorldViewDistances {
  const size = worldChunkSize(layout);
  const reachM = profile.levels.reduce(
    (reach, level) =>
      Math.max(reach, level.radiusTiles * level.tileChunks * Math.min(size.x, size.z)),
    0,
  );
  return {
    reachM,
    fogStartM: reachM * FAR_TERRAIN_RULES.FOG_START_SHARE,
    fogEndM: reachM,
    cameraMaxZ: reachM * FAR_TERRAIN_RULES.CAMERA_REACH_SHARE,
    skyDomeDiameterM:
      2 * reachM * FAR_TERRAIN_RULES.CAMERA_REACH_SHARE * FAR_TERRAIN_RULES.SKY_DOME_SHARE,
  };
}
