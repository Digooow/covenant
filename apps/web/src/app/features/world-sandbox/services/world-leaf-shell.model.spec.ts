import { describe, expect, it } from 'vitest';
import {
  LEAF_SHELL_FLAT_UV,
  LEAF_SHELL_RULES,
  type LeafShellSpec,
  type ShellSource,
  buildLeafShellGeometry,
  leafShellCells,
  leafShellSpecFor,
  leafShellSpin,
  leafShellTier,
  shellRandom,
  shellSeed,
} from './world-leaf-shell.model';

/** Dois triângulos: um no tronco (embaixo, no eixo) e um na copa (alto e afastado). */
const SOURCE: ShellSource = {
  positions: [0, 0.5, 0, 0.1, 0.5, 0, 0, 1.5, 0.1, 3, 8, 0, 4, 9, 0, 3, 9, 1],
  normals: [1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0],
  uvs: [0, 0, 0.1, 0, 0, 0.1, 0.6, 0.6, 0.8, 0.6, 0.6, 0.8],
  indices: [0, 1, 2, 3, 4, 5],
};

const SPEC: LeafShellSpec = {
  leaf: 'miuda',
  bloom: 'trombeta',
  count: 40,
  cardM: 1.5,
  crownFrom: 0.35,
  face: 0.3,
  litter: 0,
};

const AMOUNTS = { count: 40, litter: 10, cardM: 1.5, seed: 7 };

describe('world-leaf-shell.model', () => {
  it('reads the species list and the atlas cells of each tree with a crown', () => {
    const jacaranda = leafShellSpecFor('env_arvore_jacaranda-a');
    expect(jacaranda?.leaf).toBe('miuda');
    expect(jacaranda?.bloom).toBe('trombeta');
    expect(jacaranda && leafShellCells(jacaranda)).toEqual([4, 5, 10, 11]);
    expect(leafShellSpecFor('env_planta_campo-tufo-capim')).toBeUndefined();
    const glicinia = leafShellSpecFor('env_arvore_glicinia');
    expect(glicinia && leafShellSpin(glicinia)).toBe(LEAF_SHELL_RULES.hangSpin);
    expect(leafShellSpin(SPEC)).toBe(LEAF_SHELL_RULES.spin);
    expect(leafShellTier('far').count).toBeLessThan(leafShellTier('ultra').count);
    expect(leafShellTier('far').size).toBeGreaterThan(leafShellTier('ultra').size);
  });

  it('puts every card on the crown, four corners at the same point with the model colour', () => {
    const geometry = buildLeafShellGeometry(SOURCE, 10, SPEC, { ...AMOUNTS, litter: 0 });
    expect(geometry.indices).toHaveLength(40 * 6);
    expect(geometry.positions).toHaveLength(40 * 4 * 3);
    for (let card = 0; card < 40; card += 1) {
      const at = card * 12;
      const corner = geometry.positions.slice(at, at + 3);
      expect(geometry.positions.slice(at + 9, at + 12)).toEqual(corner);
      // Só o triângulo da copa (y de 8 a 9) recebe card; o do tronco fica limpo.
      expect(corner[1]).toBeGreaterThan(7.9);
      const [u, v] = geometry.uvs2.slice(card * 8, card * 8 + 2);
      expect(u).toBeGreaterThanOrEqual(0.6);
      expect(v).toBeGreaterThanOrEqual(0.6);
    }
    expect(geometry.uvs.slice(0, 8)).toEqual([0, 0, 1, 0, 1, 1, 0, 1]);
  });

  it('drops fallen flowers flat around the trunk, inside the roots reach', () => {
    const geometry = buildLeafShellGeometry(SOURCE, 10, SPEC, AMOUNTS);
    const firstLitter = 40 * 4;
    expect(geometry.positions).toHaveLength((40 + 10) * 4 * 3);
    for (let vertex = firstLitter; vertex < geometry.positions.length / 3; vertex += 1) {
      const [x = 0, y = 0, z = 0] = geometry.positions.slice(vertex * 3, vertex * 3 + 3);
      expect(Math.hypot(x, z)).toBeLessThanOrEqual(LEAF_SHELL_RULES.litterReachM);
      expect(y).toBeLessThan(0.2);
      expect(geometry.uvs[vertex * 2]).toBeGreaterThanOrEqual(LEAF_SHELL_FLAT_UV);
      expect(geometry.normals.slice(vertex * 3, vertex * 3 + 3)).toEqual([0, 1, 0]);
    }
  });

  it('is repeatable for the same seed and empty when nothing is crown', () => {
    const once = buildLeafShellGeometry(SOURCE, 10, SPEC, AMOUNTS);
    const again = buildLeafShellGeometry(SOURCE, 10, SPEC, AMOUNTS);
    expect(again.positions).toEqual(once.positions);
    const bare = buildLeafShellGeometry(SOURCE, 10, { ...SPEC, crownFrom: 0.95 }, AMOUNTS);
    expect(bare.indices).toHaveLength(0);
    expect(shellSeed('a')).not.toBe(shellSeed('b'));
    const random = shellRandom(1);
    const values = Array.from({ length: 50 }, () => random());
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
  });
});
