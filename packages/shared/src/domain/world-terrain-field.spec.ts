import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID, WorldSpawnSchema } from '../schemas/world-sync.schemas';
import { hexCenter } from './world-hex-grid';
import { getWorldMapLayout, worldPeriod } from './world-map-layout';
import {
  WORLD_TERRAIN_SHAPE,
  hexTerrainHeight,
  isInsidePlaza,
  resolveSpawnPosition,
  sampleNaturalHeight,
  sampleTerrainHeight,
  spawnPointFor,
  worldSpawnPosition,
} from './world-terrain-field';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const period = worldPeriod(layout);

describe('world-terrain-field (relevo contínuo)', () => {
  it('repeats exactly after one lap in each direction', () => {
    for (const point of [
      { x: 13.7, z: -42.1 },
      { x: 1_200.5, z: 3_301.25 },
    ]) {
      const base = sampleNaturalHeight(layout, point);
      expect(sampleNaturalHeight(layout, { x: point.x + period.x, z: point.z })).toBeCloseTo(
        base,
        6,
      );
      expect(sampleNaturalHeight(layout, { x: point.x, z: point.z - period.z })).toBeCloseTo(
        base,
        6,
      );
    }
  });

  it('keeps the shore shallow, the open sea deep and quantizes hex tops to the height step', () => {
    let land = 0;
    let sea = 0;
    let deepest = 0;
    for (let col = 0; col < layout.columns; col += 97) {
      for (let row = 0; row < layout.rows; row += 89) {
        const height = hexTerrainHeight(layout, col, row);
        expect(height).toBeGreaterThanOrEqual(
          -WORLD_TERRAIN_SHAPE.OPEN_SEA_DEPTH_M - layout.heightStepM,
        );
        expect((height / layout.heightStepM) % 1).toBeCloseTo(0, 6);
        deepest = Math.min(deepest, height);
        if (height > layout.waterLevelM) land += 1;
        else sea += 1;
      }
    }
    expect(land).toBeGreaterThan(sea / 2);
    expect(sea).toBeGreaterThan(0);
    expect(deepest).toBeLessThan(-200);
  });

  it('finds a dry, flat spawn plaza', () => {
    const spawn = worldSpawnPosition(layout);
    expect(spawn.y).toBeGreaterThan(layout.waterLevelM);
    expect(isInsidePlaza(layout, spawn)).toBe(true);
    expect(sampleTerrainHeight(layout, spawn.x + 6, spawn.z - 5)).toBe(spawn.y);
    const payload = { mapId: layout.mapId, position: spawn, restored: false };
    expect(WorldSpawnSchema.parse(payload)).toEqual(payload);
  });

  it('spreads accounts around the plaza deterministically', () => {
    const first = spawnPointFor(layout, '11111111-1111-4111-8111-111111111111');
    const second = spawnPointFor(layout, '22222222-2222-4222-8222-222222222222');
    expect(Math.hypot(first.x - second.x, first.z - second.z)).toBeGreaterThan(0.5);
    expect(spawnPointFor(layout, 'abc')).toEqual(spawnPointFor(layout, 'abc'));
  });

  it('restores a valid last position and rejects one below the ground', () => {
    expect(resolveSpawnPosition(layout, null)).toEqual({
      position: spawnPointFor(layout, ''),
      restored: false,
    });
    const spawn = worldSpawnPosition(layout);
    const near = { x: spawn.x + 3, y: spawn.y, z: spawn.z };
    const restored = resolveSpawnPosition(layout, near);
    expect(restored.restored).toBe(true);
    expect(restored.position.x).toBeCloseTo(near.x, 6);
    expect(restored.position.y).toBe(near.y);
    expect(resolveSpawnPosition(layout, { ...near, y: spawn.y - 12 }).restored).toBe(false);
    const center = hexCenter(layout.hexRadiusM, 5, 5);
    const beyond = resolveSpawnPosition(layout, {
      x: center.x + period.x,
      y: 30,
      z: center.z,
    });
    expect(beyond.position.x).toBeCloseTo(center.x, 6);
  });
});
