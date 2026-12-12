import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID, canTeleportInWorld } from '../schemas/world-sync.schemas';
import {
  ATLAS_MAP_WATER_COLOR,
  WORLD_BIOME_LABELS,
  atlasTerrainLabel,
  describeAtlasTerrain,
  resolveTeleportLanding,
  sampleAtlasMapColor,
} from './world-atlas-map';
import { WORLD_BIOMES } from './world-biome-field';
import { getWorldMapLayout, worldPeriod } from './world-map-layout';
import { worldSpawnPosition } from './world-terrain-field';
import { sampleSurfaceHeight } from './world-terrain-surface';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const spawn = worldSpawnPosition(layout);
const WORLD_METRES_PER_PIXEL = 40;
const REGION_METRES_PER_PIXEL = 4;

describe('world atlas map', () => {
  it('names every biome in pt-BR', () => {
    for (const biome of WORLD_BIOMES) expect(WORLD_BIOME_LABELS[biome].length).toBeGreaterThan(0);
  });

  it('paints the spawn plaza as land with valid channels', () => {
    const color = sampleAtlasMapColor(layout, spawn, REGION_METRES_PER_PIXEL);
    expect(color).not.toBe(ATLAS_MAP_WATER_COLOR);
    for (const channel of color) {
      expect(channel).toBeGreaterThanOrEqual(0);
      expect(channel).toBeLessThanOrEqual(255);
      expect(Number.isInteger(channel)).toBe(true);
    }
    expect(describeAtlasTerrain(layout, spawn).kind).toBe('land');
  });

  it('agrees with the terrain about water', () => {
    const period = worldPeriod(layout);
    const step = period.x / 24;
    for (let index = 0; index < 24; index += 1) {
      const point = { x: spawn.x + index * step, z: spawn.z - index * step * 0.7 };
      const terrain = describeAtlasTerrain(layout, point);
      const water = sampleSurfaceHeight(layout, point) <= layout.waterLevelM;
      expect(terrain.kind === 'water').toBe(water);
      expect(atlasTerrainLabel(terrain).length).toBeGreaterThan(0);
      if (water) {
        expect(sampleAtlasMapColor(layout, point, WORLD_METRES_PER_PIXEL)).toBe(
          ATLAS_MAP_WATER_COLOR,
        );
      }
    }
  });

  it('lands a teleport on the wrapped ground', () => {
    const period = worldPeriod(layout);
    const landing = resolveTeleportLanding(layout, { x: spawn.x + period.x, z: spawn.z });
    expect(landing.x).toBeCloseTo(spawn.x, 6);
    expect(landing.z).toBeCloseTo(spawn.z, 6);
    expect(landing.y).toBeCloseTo(sampleSurfaceHeight(layout, spawn), 6);
  });

  it('only lets admins teleport', () => {
    expect(canTeleportInWorld('ADMIN')).toBe(true);
    expect(canTeleportInWorld('PLAYER')).toBe(false);
    expect(canTeleportInWorld('MODERATOR')).toBe(false);
    expect(canTeleportInWorld(null)).toBe(false);
  });
});
