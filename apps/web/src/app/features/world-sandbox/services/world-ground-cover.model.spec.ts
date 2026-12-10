import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout, worldSpawnPosition } from '@covenant/shared';
import { GRASS_PROFILES, coverNoise, groundCoverAt } from './world-ground-cover.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

describe('Ground cover model', () => {
  it('gives the richest grass to ultra and the lightest to lite', () => {
    const { ultra, balanced, lite } = GRASS_PROFILES;
    expect(ultra.radiusM).toBeGreaterThan(balanced.radiusM);
    expect(balanced.radiusM).toBeGreaterThan(lite.radiusM);
    expect(ultra.clumpsPerM2).toBeGreaterThan(lite.clumpsPerM2);
    expect(lite.shaftChance).toBe(0);
  });

  it('keeps the noise deterministic and inside the unit range', () => {
    const value = coverNoise(12.5, -40, 3);
    expect(coverNoise(12.5, -40, 3)).toBe(value);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(1);
  });

  it('reads grass, dry grass, forest and flower shares on dry land', () => {
    const spawn = worldSpawnPosition(layout);
    const cover = groundCoverAt(layout, { x: spawn.x + 60, z: spawn.z + 60 });
    expect(cover).not.toBeNull();
    expect(cover?.lush).toBeGreaterThanOrEqual(0);
    expect(cover?.forest).toBeLessThanOrEqual(1);
    expect(cover?.flowers).toBeGreaterThan(0);
  });

  it('grows nothing under water', () => {
    const flooded = { ...layout, waterLevelM: Number.MAX_SAFE_INTEGER };
    expect(groundCoverAt(flooded, { x: 0, z: 0 })).toBeNull();
  });
});
