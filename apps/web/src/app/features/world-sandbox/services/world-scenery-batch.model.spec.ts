import { describe, expect, it } from 'vitest';
import { SCENERY_KINDS, type SceneryKind } from './world-scenery.model';
import {
  type SceneryCatalogSnapshot,
  buildRegionBatchBuffers,
  collectRawBatchTransferables,
  shouldCastShadowProxy,
} from './world-scenery-batch.model';
import { packScenery } from './world-scenery-pack.model';

function createNatureCatalog(): SceneryCatalogSnapshot {
  const mkMap = (id: number) => {
    const record = {} as Record<SceneryKind, readonly number[]>;
    for (const kind of SCENERY_KINDS) record[kind] = [id];
    return record;
  };
  return {
    kind: 'nature',
    version: 1,
    meioMaxRing: 1,
    fullDetail: true,
    hasShadowProxy: true,
    templates: [
      { id: 0, radiusXZ: 1, minY: 0, maxY: 10, heightM: 10, castsShadow: true },
      { id: 1, radiusXZ: 1, minY: 0, maxY: 10, heightM: 10, castsShadow: true },
      { id: 2, radiusXZ: 1, minY: 0, maxY: 10, heightM: 10, castsShadow: true },
    ],
    byDetail: {
      perto: mkMap(0),
      meio: mkMap(1),
      longe: mkMap(2),
    },
  };
}

describe('world-scenery-batch.model', () => {
  it('builds LOD visual buckets, shadow proxy buckets, and transferable buffers', () => {
    const packed = packScenery([
      { kind: 'tree', x: 10, y: 0, z: 0, scale: 1, yawRad: 0, variant: 0 },
      { kind: 'tree', x: 75, y: 0, z: 0, scale: 1, yawRad: 0, variant: 0 },
      { kind: 'tree', x: 200, y: 0, z: 0, scale: 1, yawRad: 0, variant: 0 },
      { kind: 'pebbles', x: 200, y: 0, z: 0, scale: 1, yawRad: 0, variant: 0 },
    ]);
    const result = buildRegionBatchBuffers({
      regionKey: 'n:0:0',
      version: 3,
      near: true,
      focus: { x: 0, y: 0, z: 0 },
      catalog: createNatureCatalog(),
      chunks: [packed],
    });
    expect(result.regionKey).toBe('n:0:0');
    expect(result.version).toBe(3);
    expect(result.visual.map((b) => [b.templateId, b.count])).toEqual([
      [0, 1],
      [1, 1],
      [2, 1],
    ]);
    expect(result.shadow.map((b) => [b.templateId, b.count])).toEqual([[2, 1]]);
    expect(collectRawBatchTransferables(result)).toHaveLength(4);
    expect(result.bounds?.minX).toBeLessThanOrEqual(9);
    expect(result.bounds?.maxX).toBeGreaterThanOrEqual(201);
  });

  it('filters shadow proxies by radius and altitude', () => {
    expect(
      shouldCastShadowProxy(
        { x: 0, y: 0, z: 0 },
        { kind: 'tree', x: 40, y: 0, z: 0, scale: 1, yawRad: 0, variant: 0 },
      ),
    ).toBe(true);
    expect(
      shouldCastShadowProxy(
        { x: 0, y: 0, z: 0 },
        { kind: 'tree', x: 90, y: 0, z: 0, scale: 1, yawRad: 0, variant: 0 },
      ),
    ).toBe(false);
    expect(
      shouldCastShadowProxy(
        { x: 0, y: 120, z: 0 },
        { kind: 'tree', x: 10, y: 0, z: 0, scale: 1, yawRad: 0, variant: 0 },
      ),
    ).toBe(false);
  });
});
