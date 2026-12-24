import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { type ChunkKey, chunkId, chunkKeyAt } from './world-hex-chunk.model';
import type { SceneryPlacement } from './world-scenery.model';
import { TRUNK_OBSTACLE, forEachTrunkNear, trunkPlacements } from './world-scenery-trunks.util';

const LAYOUT = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

function placement(kind: SceneryPlacement['kind'], x: number, z: number): SceneryPlacement {
  return { kind, x, y: 2, z, scale: 1.2, yawRad: 0, variant: 0 };
}

describe('Scenery trunks near the camera', () => {
  it('keeps only trees as trunks and remembers the filter per chunk', () => {
    const placements = [placement('tree', 1, 1), placement('rock', 2, 2), placement('pine', 3, 3)];
    const trunks = trunkPlacements(placements);
    expect(trunks.map((trunk) => trunk.kind)).toEqual(['tree', 'pine']);
    expect(trunkPlacements(placements)).toBe(trunks);
  });

  it('visits the scaled trunks of the chunks around the point and skips far ones', () => {
    const origin = { x: 1000, z: 1000 };
    const near = placement('tree', origin.x + 3, origin.z);
    const far = placement('tree', origin.x + 40, origin.z);
    const chunks = new Map<string, readonly SceneryPlacement[]>([
      [chunkId(chunkKeyAt(LAYOUT, near.x, near.z)), [near]],
      [chunkId(chunkKeyAt(LAYOUT, far.x, far.z)), [far]],
    ]);
    const read = (key: ChunkKey) => chunks.get(chunkId(key));
    const visited: number[][] = [];
    forEachTrunkNear(LAYOUT, read, origin.x, origin.z, 10, (x, z, baseY, radiusM, heightM) =>
      visited.push([x, z, baseY, radiusM, heightM]),
    );
    const shape = TRUNK_OBSTACLE.tree;
    expect(visited).toEqual([
      [near.x, near.z, near.y, (shape?.radiusM ?? 0) * 1.2, (shape?.heightM ?? 0) * 1.2],
    ]);
  });
});
