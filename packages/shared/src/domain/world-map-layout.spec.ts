import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID, WorldSpawnSchema } from '../schemas/world-sync.schemas';
import {
  clampToMapArea,
  getWorldMapLayout,
  resolveSpawnPosition,
  sampleTerrainHeight,
  spawnPointFor,
} from './world-map-layout';
import { resolveAuthoritativeMove } from './world-movement-rules';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

describe('world-map-layout (mapa persistente compartilhado)', () => {
  it('resolves unknown maps to the default clearing layout', () => {
    expect(getWorldMapLayout('mapa-inexistente')).toBe(layout);
    expect(layout.displayName).toBe('Clareira de Porto Alvor');
  });

  it('keeps the spawn core flat and sinks the shore below the water line', () => {
    expect(sampleTerrainHeight(layout, 0, 0)).toBe(0);
    expect(sampleTerrainHeight(layout, 10, -9)).toBe(0);
    expect(sampleTerrainHeight(layout, layout.shoreEndM + 4, 0)).toBeLessThan(layout.waterLevelM);
  });

  it('is deterministic so every player sees the same terrain', () => {
    expect(sampleTerrainHeight(layout, 31.5, -22.25)).toBe(
      sampleTerrainHeight(layout, 31.5, -22.25),
    );
  });

  it('clamps positions outside the playable radius back to its edge', () => {
    const clamped = clampToMapArea(layout, { x: 300, y: 2, z: 0 });
    expect(clamped).toEqual({ x: layout.playableRadiusM, y: 2, z: 0 });
    expect(clampToMapArea(layout, { x: 1, y: 0, z: 1 })).toEqual({ x: 1, y: 0, z: 1 });
  });

  it('restores the last known position when it is valid and falls back to spawn otherwise', () => {
    expect(resolveSpawnPosition(layout, null)).toEqual({
      position: spawnPointFor(layout, ''),
      restored: false,
    });
    expect(resolveSpawnPosition(layout, { x: 4, y: 0.2, z: -3 })).toEqual({
      position: { x: 4, y: 0.2, z: -3 },
      restored: true,
    });
    expect(resolveSpawnPosition(layout, { x: 4, y: -12, z: -3 }).restored).toBe(false);
    expect(resolveSpawnPosition(layout, { x: 200, y: 0, z: 0 }).restored).toBe(false);
  });

  it('spreads fresh spawns around the plaza per account so players do not overlap', () => {
    const first = spawnPointFor(layout, '11111111-1111-4111-8111-111111111111');
    const second = spawnPointFor(layout, '22222222-2222-4222-8222-222222222222');
    expect(Math.hypot(first.x, first.z)).toBeCloseTo(layout.spawnSpreadM, 6);
    expect(Math.hypot(first.x - second.x, first.z - second.z)).toBeGreaterThan(0.5);
    expect(spawnPointFor(layout, 'abc')).toEqual(spawnPointFor(layout, 'abc'));
  });

  it('applies the map area when resolving authoritative moves', () => {
    const verdict = resolveAuthoritativeMove(
      null,
      { seq: 1, position: { x: 0, y: 0, z: 90 } },
      0,
      layout,
    );
    expect(verdict.kind).toBe('accepted');
    const position = verdict.kind === 'accepted' ? verdict.position : layout.spawn;
    expect(position.z).toBeCloseTo(layout.playableRadiusM, 6);
  });

  it('validates the spawn payload sent to clients', () => {
    const payload = { mapId: layout.mapId, position: layout.spawn, restored: false };
    expect(WorldSpawnSchema.parse(payload)).toEqual(payload);
  });
});
