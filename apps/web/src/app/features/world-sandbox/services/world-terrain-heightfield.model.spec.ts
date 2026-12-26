import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout, sampleSurfaceHeight } from '@covenant/shared';
import { describe, expect, it } from 'vitest';
import {
  buildTerrainSurfaceWithHeightField,
  sampleChunkHeightField,
} from './world-terrain-heightfield.model';
import { TERRAIN_GRID } from './world-terrain-surface.model';

describe('world-terrain-heightfield.model', () => {
  it('uses 25x25 Havok collider samples and matches sampleSurfaceHeight across Z-flipped rows', () => {
    const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
    const { heightField } = buildTerrainSurfaceWithHeightField(layout, { cx: 1, cz: 2 });
    expect(heightField.samples).toBe(TERRAIN_GRID.COLLIDER_SAMPLES);
    expect(heightField.samples).toBe(25);
    expect(heightField.heights).toHaveLength(25 * 25);

    for (const [fx, fz] of [
      [0.12, 0.18],
      [0.37, 0.81],
      [0.85, 0.24],
      [0.5, 0.5],
    ] as const) {
      const x = heightField.originX + heightField.sizeX * fx;
      const z = heightField.originZ + heightField.sizeZ * fz;
      const fast = sampleChunkHeightField(heightField, x, z);
      const exact = sampleSurfaceHeight(layout, { x, z });
      expect(fast).not.toBeNull();
      expect(Math.abs((fast ?? 0) - exact)).toBeLessThan(0.5);
    }

    expect(
      sampleChunkHeightField(heightField, heightField.originX - 1, heightField.originZ),
    ).toBeNull();
    expect(
      sampleChunkHeightField(
        heightField,
        heightField.originX,
        heightField.originZ + heightField.sizeZ + 1,
      ),
    ).toBeNull();
  });
});
