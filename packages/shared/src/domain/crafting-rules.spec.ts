import { describe, expect, it } from 'vitest';
import { CHARACTER_SKILL_NODES } from './character-skill-catalog';
import {
  CRAFT_STATIONS,
  RECIPE_DEFS,
  craftQuality,
  craftedRarity,
  getRecipe,
  lifeskillActionSeconds,
  lifeskillActionXp,
  masterworkChance,
  recipeInputAccepts,
  recipesForStation,
  weightedInputQuality,
} from './crafting-rules';
import { ITEM_DEFS, getItemDef } from './item-catalog';

describe('crafting-rules: catálogo', () => {
  it('toda receita usa estação, skill e itens que existem', () => {
    const skillIds = new Set(CHARACTER_SKILL_NODES.map((node) => node.id));
    for (const recipe of RECIPE_DEFS) {
      expect(CRAFT_STATIONS).toContain(recipe.station);
      expect(skillIds.has(recipe.skillId)).toBe(true);
      expect(getItemDef(recipe.outputKey)).toBeDefined();
      for (const input of recipe.inputs) {
        const accepted = ITEM_DEFS.some((item) => recipeInputAccepts(input, item));
        expect(accepted, `${recipe.id} sem item para ${input.match}`).toBe(true);
      }
    }
  });

  it('tem ids únicos e acha receita por estação', () => {
    const ids = RECIPE_DEFS.map((recipe) => recipe.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(recipesForStation('serraria').map((recipe) => recipe.id)).toEqual(['tabua']);
    expect(getRecipe('lingote_aco')?.recommendedRank).toBe(40);
  });

  it('aceita entrada por etiqueta e por chave', () => {
    const tabua = getRecipe('tabua')!;
    expect(recipeInputAccepts(tabua.inputs[0]!, getItemDef('tora_ipe')!)).toBe(true);
    expect(recipeInputAccepts(tabua.inputs[0]!, getItemDef('pedra')!)).toBe(false);
  });

  it('a skill de coleta existe no grupo de extração', () => {
    const foraging = CHARACTER_SKILL_NODES.find((node) => node.id === 'foraging');
    expect(foraging).toMatchObject({ parentId: 'extraction', primaryAttr: 'perception' });
  });
});

describe('crafting-rules: fórmulas do GDD', () => {
  it('qualidade nos extremos', () => {
    expect(craftQuality({ inputQuality: 100, skillRank: 100, stationBonus: 5, luck: 0 })).toBe(100);
    expect(craftQuality({ inputQuality: 100, skillRank: 0, stationBonus: 0, luck: 0 })).toBe(65);
    expect(craftQuality({ inputQuality: 10, skillRank: 100, stationBonus: 5, luck: 0 })).toBe(42);
    expect(craftQuality({ inputQuality: 1, skillRank: 0, stationBonus: 0, luck: -99 })).toBe(1);
  });

  it('chance de obra-prima com teto de 4%', () => {
    expect(masterworkChance(0, 25)).toBeCloseTo(0.005, 6);
    expect(masterworkChance(100, 25)).toBeCloseTo(0.04, 6);
    expect(masterworkChance(45, 25)).toBeCloseTo(0.015, 6);
  });

  it('tempo e XP da ação de lifeskill', () => {
    expect(lifeskillActionSeconds(5, 0, 25)).toBeCloseTo(6.25, 6);
    expect(lifeskillActionSeconds(5, 100, 25)).toBeCloseTo(2.5, 6);
    expect(lifeskillActionSeconds(20, 70, 70)).toBe(20);
    expect(lifeskillActionXp(2, 0, 25)).toBe(45);
    expect(lifeskillActionXp(2, 100, 25)).toBe(6);
    expect(lifeskillActionXp(4, 70, 70)).toBe(50);
  });

  it('qualidade das entradas ponderada pelo peso', () => {
    const q = weightedInputQuality([
      { quality: 80, quantity: 3, weightKg: 2 },
      { quality: 20, quantity: 1, weightKg: 1.5 },
    ]);
    expect(q).toBe(68);
  });

  it('raridade do item criado segue o material principal', () => {
    expect(craftedRarity('machado_aco', 'lingote_aco')).toBe('raro');
    expect(craftedRarity('tabua', 'tora_ipe')).toBe('incomum');
    expect(craftedRarity('tabua', 'tora_pinheiro')).toBe('comum');
  });
});
