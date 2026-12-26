import { getWorldMapLayout } from '@covenant/shared';
import {
  buildFarImpostors,
  buildFarTerrainTileFromMask,
  withBorderSkirts,
} from './world-far-terrain.model';
import { scatterGrassTile } from './world-grass-scatter.model';
import {
  CLOSE_GRASS_PROFILES,
  FAR_GRASS_PROFILES,
  GRASS_PROFILES,
  HORIZON_GRASS_PROFILES,
} from './world-ground-cover.model';
import { generateChunkScenery } from './world-scenery.model';
import { packScenery } from './world-scenery-pack.model';
import { TERRAIN_GRID } from './world-terrain-surface.model';
import { buildTerrainSurfaceWithHeightField } from './world-terrain-heightfield.model';
import type { GrassRingName, WorldGenRequest, WorldGenResponse } from './world-gen.protocol';

const RING_PROFILES: Readonly<Record<GrassRingName, typeof GRASS_PROFILES>> = {
  close: CLOSE_GRASS_PROFILES,
  near: GRASS_PROFILES,
  far: FAR_GRASS_PROFILES,
  horizon: HORIZON_GRASS_PROFILES,
};

export function executeWorldGenRequest(request: WorldGenRequest): WorldGenResponse {
  const startedAt = performance.now();
  const layout = getWorldMapLayout(request.mapId);
  if (request.kind === 'chunk') {
    const built = buildTerrainSurfaceWithHeightField(layout, request.key);
    const surface = withBorderSkirts(built.surface, TERRAIN_GRID.CELLS_X, TERRAIN_GRID.CELLS_Z);
    const scenery = generateChunkScenery(layout, request.key);
    return {
      id: request.id,
      kind: 'chunk',
      durationMs: performance.now() - startedAt,
      surface,
      heightField: built.heightField,
      packedScenery: packScenery(scenery),
    };
  }
  if (request.kind === 'farTile') {
    const surface = buildFarTerrainTileFromMask(
      layout,
      request.level,
      request.tile,
      request.openMask,
      request.openCount,
    );
    const impostors = surface
      ? buildFarImpostors(layout, request.level, request.tile, request.openMask, surface.positions)
      : null;
    return {
      id: request.id,
      kind: 'farTile',
      durationMs: performance.now() - startedAt,
      surface,
      impostors,
    };
  }
  const profile = RING_PROFILES[request.ring][request.tier];
  const scatter = scatterGrassTile(layout, request.tile, profile);
  return {
    id: request.id,
    kind: 'grassTile',
    durationMs: performance.now() - startedAt,
    scatter,
  };
}
