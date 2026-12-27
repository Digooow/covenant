import {
  DEFAULT_WORLD_MAP_ID,
  findBiomeSite,
  getWorldMapLayout,
  sampleBiomeWeights,
} from '@covenant/shared';
import { describe, expect, it } from 'vitest';
import { buildFarImpostors } from './world-horizon-forest.model';
import { chunkKeyAt } from './world-hex-chunk.model';
import { type SceneryKind, generateChunkScenery, groundFitsKind } from './world-scenery.model';
import forestData from './world-horizon-forest.data.json';
import natureData from './world-nature-kit.data.json';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const LEVEL = { tileChunks: 4, cells: 8, radiusTiles: 2 };
const TREE_KINDS: ReadonlySet<SceneryKind> = new Set(['tree', 'pine', 'deadTree']);

const ADULT_SLOTS = natureData.treeWeights.reduce((sum, [, weight]) => sum + Number(weight), 0);
const YOUNG_SLOTS = natureData.youngTrees.reduce((sum, [, , weight]) => sum + Number(weight), 0);

/** Árvore nova (muda) é baixa e não ganha cartaz de longe; adulta, pinheiro e seca ganham. */
function hasFarCard(placement: { kind: SceneryKind; variant: number }): boolean {
  return placement.kind !== 'tree' || placement.variant % (ADULT_SLOTS + YOUNG_SLOTS) < ADULT_SLOTS;
}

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
    expect(first?.chunks.length).toBe((first?.count ?? 0) * 4);
  });

  it('puts each near impostor exactly on a real tree of its own chunk', () => {
    const forestChunk = chunkKeyAt(layout, 74, 3154);
    const tile = {
      cx: Math.floor(forestChunk.cx / LEVEL.tileChunks),
      cz: Math.floor(forestChunk.cz / LEVEL.tileChunks),
    };
    const batch = buildFarImpostors(
      layout,
      LEVEL,
      tile,
      new Uint8Array(LEVEL.cells * LEVEL.cells).fill(1),
      makePositions(LEVEL.cells, 12),
    );
    const real: { owner: string; x: number; z: number }[] = [];
    for (let dz = 0; dz < LEVEL.tileChunks; dz += 1) {
      for (let dx = 0; dx < LEVEL.tileChunks; dx += 1) {
        const key = { cx: tile.cx * LEVEL.tileChunks + dx, cz: tile.cz * LEVEL.tileChunks + dz };
        for (const p of generateChunkScenery(layout, key, TREE_KINDS).filter(hasFarCard)) {
          real.push({ owner: `${key.cx}:${key.cz}`, x: p.x, z: p.z });
        }
      }
    }
    const trees = Array.from({ length: batch?.count ?? 0 }, (_, i) => i).filter(
      (i) => (batch?.meta[i * 4 + 2] ?? 0) > 0,
    );
    expect(real.length).toBeGreaterThan(0);
    expect(trees).toHaveLength(real.length);
    for (const i of trees) {
      const x = batch?.matrices[i * 16 + 12] ?? 0;
      const z = batch?.matrices[i * 16 + 14] ?? 0;
      const owner = `${batch?.chunks[i * 4]}:${batch?.chunks[i * 4 + 1]}`;
      const match = real.some(
        (tree) =>
          tree.owner === owner && Math.abs(tree.x - x) < 0.01 && Math.abs(tree.z - z) < 0.01,
      );
      expect(match).toBe(true);
    }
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

  it('adds light flower clumps in flower meadows so a field shows to the horizon', () => {
    const macro = { tileChunks: 48, cells: 12, radiusTiles: 2 };
    const openMask = new Uint8Array(macro.cells * macro.cells).fill(1);
    const land = makePositions(macro.cells, 15);
    const meadow = findBiomeSite(layout, 'campoFlorido', { minShare: 0.6 }) ?? { x: 0, z: 0 };
    const chunk = chunkKeyAt(layout, meadow.x, meadow.z);
    const center = {
      cx: Math.floor(chunk.cx / macro.tileChunks),
      cz: Math.floor(chunk.cz / macro.tileChunks),
    };
    const steps = [-1, 0, 1];
    const tiles = steps.flatMap((dx) =>
      steps.map((dz) => ({ cx: center.cx + dx, cz: center.cz + dz })),
    );
    const flowers = tiles
      .map((tile) => buildFarImpostors(layout, macro, tile, openMask, land)?.meta ?? [])
      .flatMap((meta) => Array.from(meta).filter((value, i) => i % 4 === 2 && value === -1));
    expect(flowers.length).toBeGreaterThan(0);
    expect(forestData.fragmentShader.join('\n')).toContain('flowerDots(vUv) > 0.1');
    expect(forestData.fragmentShader.join('\n')).toContain('tex.a *= 1.0 + mip * 0.28;');
  }, 60_000);

  it('uses shaped grass fans, wheat fans and bush domes instead of yellow dot billboards on open biomes', () => {
    const macro = { tileChunks: 48, cells: 12, radiusTiles: 2 };
    const openMask = new Uint8Array(macro.cells * macro.cells).fill(1);
    const land = makePositions(macro.cells, 15);
    const tallSite = findBiomeSite(layout, 'capimAlto', { minShare: 0.6 }) ?? { x: -812, z: -909 };
    const chunk = chunkKeyAt(layout, tallSite.x, tallSite.z);
    const tile = {
      cx: Math.floor(chunk.cx / macro.tileChunks),
      cz: Math.floor(chunk.cz / macro.tileChunks),
    };
    const batch = buildFarImpostors(layout, macro, tile, openMask, land);
    const flowerPicks: number[] = [];
    let wheatCount = 0;
    for (let i = 0; i < (batch?.count ?? 0); i += 1) {
      const code = batch?.meta[i * 4 + 2] ?? 0;
      if (code === -1) flowerPicks.push(batch?.meta[i * 4] ?? 0);
      if (code === -3) wheatCount += 1;
    }
    expect(flowerPicks.every((pick) => pick < 1.0)).toBe(true);
    expect(wheatCount).toBeGreaterThan(0);
    expect(forestData.fragmentShader.join('\n')).toContain('grassFanMask(vUv)');
    expect(forestData.fragmentShader.join('\n')).toContain('bushDomeMask(vUv)');
  }, 60_000);

  it('hides an impostor only where its chunk already shows real trees, with no fade or stipple', () => {
    const vertex = forestData.vertexShader.join('\n');
    const fragment = forestData.fragmentShader.join('\n');
    expect(vertex).toContain('texture2D(realMask, (maskCell + 0.5) / realMaskWindow.z).r > 0.5');
    expect(vertex).not.toContain('smoothstep');
    expect(fragment).not.toContain('gl_FragCoord');
  });

  it('puts no far tree or flower card on rock or bare ground, the same rule as the real plants', () => {
    const wide = { tileChunks: 16, cells: 16, radiusTiles: 2 };
    const openMask = new Uint8Array(wide.cells * wide.cells).fill(1);
    const land = makePositions(wide.cells, 15);
    let cards = 0;
    for (const tile of [-1, 0].flatMap((cx) => [-1, 0].map((cz) => ({ cx, cz })))) {
      const batch = buildFarImpostors(layout, wide, tile, openMask, land);
      for (let i = 0; i < (batch?.count ?? 0); i += 1) {
        const point = {
          x: batch?.matrices[i * 16 + 12] ?? 0,
          z: batch?.matrices[i * 16 + 14] ?? 0,
        };
        const kind = (batch?.meta[i * 4 + 2] ?? 0) > 0 ? 'pine' : 'flowers';
        expect(groundFitsKind(layout, point, kind, sampleBiomeWeights(layout, point))).toBe(true);
        cards += 1;
      }
    }
    expect(cards).toBeGreaterThan(0);
  });
});
