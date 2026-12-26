import { DEFAULT_WORLD_MAP_ID, findBiomeSite, getWorldMapLayout } from '@covenant/shared';
import { chunkKeyAt } from './world-hex-chunk.model';
import { NATURE_KIT_CATALOG } from './world-nature-kit.catalog';
import { type SceneryPlacement, generateChunkScenery } from './world-scenery.model';
import {
  CANOPY_KINDS,
  CANOPY_REACH_M,
  type CanopyCandidate,
  thinCanopy,
  treeCrown,
} from './world-tree-canopy.model';

const EPSILON_M = 1e-6;
const FIELD_M = 160;
const CANDIDATES = 900;
/** Folga do espaço da espécie mais fechada (densidade 0,9) sobre o espaçamento de 0,75. */
const MIN_FIT = 0.6;
const MAX_GROW = 1.15;

/** Sorteio fixo (LCG) para o teste não depender de `Math.random`. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}

function randomTrees(count: number, seed: number): SceneryPlacement[] {
  const next = seeded(seed);
  return Array.from({ length: count }, () => ({
    kind: next() < 0.35 ? 'pine' : 'tree',
    x: next() * FIELD_M,
    y: 0,
    z: next() * FIELD_M,
    scale: 0.9 + next() * 0.45,
    yawRad: next() * Math.PI * 2,
    variant: Math.floor(next() * 1200),
  }));
}

function crownRadius(placement: SceneryPlacement): number {
  return treeCrown(placement).radiusM;
}

function overlaps(trees: readonly SceneryPlacement[]): number {
  let count = 0;
  for (let i = 0; i < trees.length; i += 1) {
    for (let j = i + 1; j < trees.length; j += 1) {
      const a = trees[i] as SceneryPlacement;
      const b = trees[j] as SceneryPlacement;
      const gap = Math.hypot(a.x - b.x, a.z - b.z);
      if (crownRadius(a) + crownRadius(b) > gap + EPSILON_M) count += 1;
    }
  }
  return count;
}

const isLeftOf = (p: SceneryPlacement, half: number) => p.x < half;
const key = (p: SceneryPlacement) => `${p.x.toFixed(4)}:${p.z.toFixed(4)}:${p.variant}`;

describe('world-tree-canopy.model', () => {
  it('lets crowns grow until they touch the neighbour, never into each other', () => {
    const candidates = randomTrees(CANDIDATES, 7).map((placement) => ({ placement, owned: true }));
    const kept = thinCanopy(candidates);
    expect(kept.length).toBeGreaterThan(20);
    expect(kept.length).toBeLessThan(CANDIDATES / 3);
    expect(overlaps(kept)).toBe(0);
  });

  it('reaches the same trees when the field is split in two pieces that read the border', () => {
    const trees = randomTrees(CANDIDATES, 11);
    const whole = thinCanopy(trees.map((placement) => ({ placement, owned: true }))).map(key);
    const half = FIELD_M / 2;
    const piece = (left: boolean): CanopyCandidate[] =>
      trees
        .filter((p) => (left ? p.x < half + CANOPY_REACH_M : p.x >= half - CANOPY_REACH_M))
        .map((placement) => ({ placement, owned: left === isLeftOf(placement, half) }));
    const left = thinCanopy(piece(true)).map(key);
    const right = thinCanopy(piece(false)).map(key);
    expect([...left, ...right].sort()).toEqual([...whole].sort());
  });

  it('grows or shrinks the whole tree to fit, never squeezing only its width', () => {
    const trees = randomTrees(CANDIDATES, 5);
    const kept = thinCanopy(trees.map((placement) => ({ placement, owned: true })));
    const before = new Map(trees.map((tree) => [key({ ...tree, scale: 1 }), tree.scale]));
    for (const tree of kept) {
      const original = before.get(key({ ...tree, scale: 1 })) ?? 0;
      expect(tree).not.toHaveProperty('spread');
      expect(tree.scale / original).toBeGreaterThanOrEqual(MIN_FIT);
      expect(tree.scale / original).toBeLessThanOrEqual(MAX_GROW + EPSILON_M);
    }
  });

  it('reads each tree crown from the same model list as the nature kit', () => {
    NATURE_KIT_CATALOG.tree.forEach((model, variant) => {
      const crown = treeCrown({ kind: 'tree', x: 0, y: 0, z: 0, scale: 1, yawRad: 0, variant });
      expect(crown.heightM).toBeCloseTo(model.heightM, 6);
      expect(crown.radiusM).toBeGreaterThan(model.heightM * 0.2);
    });
  });

  it('keeps forest crowns apart across the border of two real chunks', () => {
    const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
    const site = findBiomeSite(layout, 'floresta', { minShare: 0.95, marginM: 80 });
    if (!site) throw new Error('nenhum lugar de floresta no mapa');
    const first = chunkKeyAt(layout, site.x, site.z);
    const trees = [first, { cx: first.cx + 1, cz: first.cz }].flatMap((chunk) =>
      generateChunkScenery(layout, chunk).filter((p) => CANOPY_KINDS.has(p.kind)),
    );
    expect(trees.length).toBeGreaterThan(4);
    expect(overlaps(trees)).toBe(0);
    expect(new Set(trees.map(key)).size).toBe(trees.length);
  });
});
