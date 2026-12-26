import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { NATURE_KIT_CATALOG } from './world-nature-kit.catalog';
import {
  TREE_MODEL_KEYS,
  TREE_SPECIES,
  chooseStandTree,
  modelHeightM,
  speciesOfPlacement,
  standTreeAt,
  treeStandAt,
  variantForModel,
} from './world-tree-species.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const VARIANTS = 1200;
const SIZE_ORDER = ['pequena', 'media', 'grande', 'gigante'];

describe('world-tree-species.model', () => {
  it('describes every species with a real model, biome, climate, rarity, size and density', () => {
    for (const species of TREE_SPECIES) {
      expect(Object.keys(species.biomes).length).toBeGreaterThan(0);
      expect(species.climate.length).toBeGreaterThan(0);
      expect(species.heightM[0]).toBeLessThan(species.heightM[1]);
      expect(species.heightM[1]).toBeLessThanOrEqual(30);
      expect(modelHeightM(species.model)).toBeGreaterThan(0);
      if (species.kind === 'pine') expect(species.model).toBe('pinheiro');
      else expect(TREE_MODEL_KEYS).toContain(species.model);
    }
  });

  it('puts each species back on its own model through the variant', () => {
    expect(NATURE_KIT_CATALOG.tree).toHaveLength(TREE_MODEL_KEYS.length);
    for (const model of TREE_MODEL_KEYS) {
      for (const roll of [0, 0.37, 0.99]) {
        const variant = variantForModel(model, roll, VARIANTS);
        expect(variant).toBeLessThan(VARIANTS);
        expect(TREE_MODEL_KEYS[variant % TREE_MODEL_KEYS.length]).toBe(model);
        expect(speciesOfPlacement('tree', variant)?.model).toBe(model);
      }
    }
  });

  it('gives a stand one dominant species and a companion of the same climate and near size', () => {
    let stands = 0;
    for (let i = 0; i < 60; i += 1) {
      const stand = treeStandAt(layout, { x: i * 137, z: i * 211 }, 'bosque');
      if (!stand) continue;
      stands += 1;
      expect(['comum', 'incomum']).toContain(stand.dominant.rarity);
      if (stand.companion) {
        expect(stand.companion.climate).toBe(stand.dominant.climate);
        const gap = Math.abs(
          SIZE_ORDER.indexOf(stand.companion.size) - SIZE_ORDER.indexOf(stand.dominant.size),
        );
        expect(gap).toBeLessThanOrEqual(1);
      }
    }
    expect(stands).toBe(60);
  });

  it('keeps trees of one stand at a similar height inside their species range', () => {
    const stand = treeStandAt(layout, { x: 500, z: 900 }, 'floresta');
    if (!stand) throw new Error('floresta sem espécie');
    const heights = [0, 0.25, 0.5, 0.75, 0.99].map((roll) => chooseStandTree(stand, 0, roll));
    for (const { species, heightM } of heights) {
      expect(heightM).toBeGreaterThanOrEqual(species.heightM[0]);
      expect(heightM).toBeLessThanOrEqual(species.heightM[1]);
    }
    const values = heights.map((tree) => tree.heightM);
    const [low, high] = stand.dominant.heightM;
    expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual((high - low) * 0.5);
  });

  it('reads the same stand from any point of it and grows no tree in a treeless biome', () => {
    const a = treeStandAt(layout, { x: 2400, z: 2400 }, 'floresta');
    const b = treeStandAt(layout, { x: 2401, z: 2399 }, 'floresta');
    expect(a).toEqual(b);
    expect(treeStandAt(layout, { x: 0, z: 0 }, 'deserto')).toBeNull();
    expect(standTreeAt(layout, { x: 0, z: 0 }, 'pedreira', [0, 0, 0], VARIANTS)).toBeNull();
  });
});
