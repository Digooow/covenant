import { describe, expect, it } from 'vitest';
import { triangleCount } from './world-tree-geometry.util';
import {
  STYLIZED_TREE_PALETTES,
  buildStylizedTreeGeometry,
  shouldUseStylizedTrees,
  stylizedPaletteKeyForSpecies,
} from './world-stylized-tree.model';

describe('Árvores estilizadas Ghibli/Zelda', () => {
  it('usa árvores estilizadas por padrão e respeita ?arvores=tripo e ?arvores=procedural', () => {
    expect(shouldUseStylizedTrees('')).toBe(true);
    expect(shouldUseStylizedTrees('?ceuHora=2026-12-28T15:00:00Z')).toBe(true);
    expect(shouldUseStylizedTrees('?arvores=tripo')).toBe(false);
    expect(shouldUseStylizedTrees('?arvores=procedural')).toBe(false);
  });

  it('mapeia todas as espécies ativas para paletas válidas', () => {
    expect(stylizedPaletteKeyForSpecies('env_arvore_carvalho-anciao')).toBe('carvalhoAnciao');
    expect(stylizedPaletteKeyForSpecies('env_arvore_flamboyant-b')).toBe('flamboyantB');
    expect(stylizedPaletteKeyForSpecies('env_arvore_jacaranda-c')).toBe('jacarandaB');
    expect(stylizedPaletteKeyForSpecies('env_arvore_pinheiro')).toBe('pinheiro');
    expect(stylizedPaletteKeyForSpecies('env_arvore_desconhecida')).toBe('carvalhoAnciao');
  });

  it('mantém orçamento leve de triângulos em todos os níveis e altura exata', () => {
    const ultra = buildStylizedTreeGeometry('carvalhoAnciao', 20, 'ultra', 1);
    const balanced = buildStylizedTreeGeometry('carvalhoAnciao', 20, 'balanced', 1);
    const lite = buildStylizedTreeGeometry('carvalhoAnciao', 20, 'lite', 1);
    const far = buildStylizedTreeGeometry('carvalhoAnciao', 20, 'far', 1);

    expect(triangleCount(balanced)).toBeLessThan(4_500);
    expect(triangleCount(lite)).toBeLessThan(triangleCount(balanced));
    expect(triangleCount(far)).toBeLessThan(triangleCount(lite));
    expect(triangleCount(far)).toBeGreaterThan(150);

    const maxY = Math.max(...ultra.positions.filter((_, idx) => idx % 3 === 1));
    expect(maxY).toBeCloseTo(20, 2);
  });

  it('marca casca com alpha 0 e copa com alpha 1 para o shader pintar separado', () => {
    const geo = buildStylizedTreeGeometry('pinheiro', 18, 'balanced', 3);
    const alphas = geo.colors.filter((_, idx) => idx % 4 === 3);
    expect(alphas).toContain(0);
    expect(alphas).toContain(1);
    expect(STYLIZED_TREE_PALETTES.pinheiro.conifer).toBe(true);
  });
});
