import {
  DEFAULT_WORLD_MAP_ID,
  type HexIndex,
  getWorldMapLayout,
  hexAt,
  hexCenter,
} from '@covenant/shared';
import type { SceneryPlacement } from './world-scenery.model';
import { type HexSceneryReader, chunkCanopy } from './world-tree-canopy-chunk.model';

const SPARSE_EVERY = 9;

function treeReader(calls: HexIndex[]): HexSceneryReader {
  return (layout, index) => {
    calls.push(index);
    if ((index.col * 7 + index.row * 3) % SPARSE_EVERY !== 0) return [];
    const center = hexCenter(layout.hexRadiusM, index.col, index.row);
    const tree: SceneryPlacement = {
      kind: 'tree',
      x: center.x,
      y: 0,
      z: center.z,
      scale: 1,
      yawRad: ((index.col * 13 + index.row * 5) % 100) / 16,
      variant: index.col * 31 + index.row,
    };
    return [tree];
  };
}

describe('world-tree-canopy-chunk.model', () => {
  it('returns only trees of the chunk, after reading the border once per hex', () => {
    const layout = { ...getWorldMapLayout(DEFAULT_WORLD_MAP_ID) };
    const calls: HexIndex[] = [];
    const read = treeReader(calls);
    const key = { cx: 3, cz: 4 };
    const trees = chunkCanopy(layout, key, read);
    const firstCalls = calls.length;
    expect(firstCalls).toBeGreaterThan(layout.chunkHexes ** 2);
    expect(trees.length).toBeGreaterThan(0);
    for (const tree of trees) {
      const index = hexAt(layout.hexRadiusM, tree.x, tree.z);
      expect(Math.floor(index.col / layout.chunkHexes)).toBe(key.cx);
      expect(Math.floor(index.row / layout.chunkHexes)).toBe(key.cz);
    }
    expect(chunkCanopy(layout, key, read)).toEqual(trees);
    expect(calls).toHaveLength(firstCalls);
  });
});
