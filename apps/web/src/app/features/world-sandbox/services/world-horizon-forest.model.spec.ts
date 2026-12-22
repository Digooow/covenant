import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { describe, expect, it } from 'vitest';
import { buildFarImpostors } from './world-horizon-forest.model';
import { chunkKeyAt } from './world-hex-chunk.model';
import forestData from './world-horizon-forest.data.json';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const LEVEL = { tileChunks: 4, cells: 8, radiusTiles: 2 };

function makePositions(cells: number, y: number): Float32Array {
  const stride = cells + 1;
  const arr = new Float32Array(stride * stride * 3);
  for (let i = 0; i < stride * stride; i += 1) arr[i * 3 + 1] = y;
  return arr;
}

describe('world-horizon-forest.model', () => {
  it('generates deterministic forest impostors above water and skips submerged cells', () => {
    const forestChunk = chunkKeyAt(layout, 74, 3154);
    const tile = {
      cx: Math.floor(forestChunk.cx / LEVEL.tileChunks),
      cz: Math.floor(forestChunk.cz / LEVEL.tileChunks),
    };
    const openMask = new Uint8Array(LEVEL.cells * LEVEL.cells).fill(1);
    const land = makePositions(LEVEL.cells, 12);
    const first = buildFarImpostors(layout, LEVEL, tile, openMask, land);
    const second = buildFarImpostors(layout, LEVEL, tile, openMask, land);
    expect(first).not.toBeNull();
    expect(first?.count).toBeGreaterThan(0);
    expect(first?.matrices).toEqual(second?.matrices);
    expect(first?.meta.length).toBe((first?.count ?? 0) * 4);

    const underwater = makePositions(LEVEL.cells, layout.waterLevelM - 5);
    expect(buildFarImpostors(layout, LEVEL, tile, openMask, underwater)).toBeNull();
  });

  it('generates sparser macro-band impostors covering open cells across the planet', () => {
    const macro = { tileChunks: 48, cells: 12, radiusTiles: 2 };
    const openMask = new Uint8Array(macro.cells * macro.cells).fill(1);
    const land = makePositions(macro.cells, 15);
    const batch = buildFarImpostors(layout, macro, { cx: 0, cz: 0 }, openMask, land);
    expect(batch).not.toBeNull();
    expect(batch?.count).toBeGreaterThan(0);
    const coveredMask = new Uint8Array(macro.cells * macro.cells);
    expect(buildFarImpostors(layout, macro, { cx: 0, cz: 0 }, coveredMask, land)).toBeNull();
  });

  it('starts impostors exactly where real trees stop, with no fade or stipple', () => {
    const vertex = forestData.vertexShader.join('\n');
    const fragment = forestData.fragmentShader.join('\n');
    expect(vertex).toContain('if (distance(seed, focusPos.xz) < fadeRange.y)');
    expect(vertex).not.toContain('smoothstep');
    expect(fragment).not.toContain('gl_FragCoord');
  });
});
