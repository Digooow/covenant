import { describe, expect, it } from 'vitest';
import {
  PACKED_SCENERY_STRIDE,
  createScratchPlacement,
  extractPackedPlacements,
  forEachPackedPlacement,
  isPackedScenery,
  packScenery,
  pushPackedSceneryBuffers,
  unpackScenery,
} from './world-scenery-pack.model';
import type { SceneryPlacement } from './world-scenery.model';

const SAMPLE: readonly SceneryPlacement[] = [
  { kind: 'tree', x: 12.5, y: 3.25, z: -48.75, scale: 1.15, yawRad: 2.1, variant: 734 },
  { kind: 'pebbles', x: -100, y: 0, z: 250.5, scale: 0.9, yawRad: 0.25, variant: 3 },
  { kind: 'cactus', x: 420.125, y: 14, z: -90, scale: 1.0, yawRad: 5.5, variant: 1199 },
];

function expectPlacementClose(actual: SceneryPlacement, expected: SceneryPlacement): void {
  expect(actual.kind).toBe(expected.kind);
  expect(actual.variant).toBe(expected.variant);
  expect(actual.x).toBeCloseTo(expected.x, 4);
  expect(actual.y).toBeCloseTo(expected.y, 4);
  expect(actual.z).toBeCloseTo(expected.z, 4);
  expect(actual.scale).toBeCloseTo(expected.scale, 4);
  expect(actual.yawRad).toBeCloseTo(expected.yawRad, 4);
}

describe('world-scenery-pack.model', () => {
  it('round-trips placements through compact transferable typed arrays', () => {
    const packed = packScenery(SAMPLE);
    expect(packed.count).toBe(SAMPLE.length);
    expect(packed.kinds.byteLength).toBe(SAMPLE.length);
    expect(packed.floats).toHaveLength(SAMPLE.length * PACKED_SCENERY_STRIDE);
    expect(packed.variants).toHaveLength(SAMPLE.length);

    const buffers = new Set<ArrayBuffer>();
    pushPackedSceneryBuffers(packed, buffers);
    expect(buffers.size).toBe(3);

    const unpacked = unpackScenery(packed);
    expect(unpacked).toHaveLength(SAMPLE.length);
    SAMPLE.forEach((expected, i) => {
      const actual = unpacked[i];
      expect(actual).toBeDefined();
      if (actual) expectPlacementClose(actual, expected);
    });
  });

  it('handles empty placement lists', () => {
    const packed = packScenery([]);
    expect(packed.count).toBe(0);
    expect(unpackScenery(packed)).toEqual([]);
  });

  it('iterates packed placements reusing one scratch object and extracts matching kinds', () => {
    const packed = packScenery(SAMPLE);
    expect(isPackedScenery(packed)).toBe(true);
    expect(isPackedScenery(SAMPLE)).toBe(false);

    const scratch = createScratchPlacement();
    const seenRefs = new Set<object>();
    const seenKinds: string[] = [];
    forEachPackedPlacement(packed, scratch, (placement) => {
      seenRefs.add(placement);
      seenKinds.push(placement.kind);
    });
    expect(seenRefs.size).toBe(1);
    expect(seenKinds).toEqual(['tree', 'pebbles', 'cactus']);

    const extracted = extractPackedPlacements(
      packed,
      (kind) => kind === 'tree' || kind === 'cactus',
    );
    expect(extracted.map((item) => item.kind)).toEqual(['tree', 'cactus']);
    expect(extracted[0]?.variant).toBe(734);
    expect(extracted[1]?.variant).toBe(1199);
  });
});
