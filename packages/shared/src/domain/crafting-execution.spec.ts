import { describe, expect, it } from 'vitest';
import {
  CRAFT_EXECUTION,
  PORTABLE_CRAFT_STATIONS,
  applySkillXp,
  cascadeSkillXp,
  craftQueueDurationMs,
  craftSkillXp,
  isWithinStationReach,
  planRecipeConsumption,
  plazaStationPosition,
  rollCraftOutputs,
} from './crafting-execution';
import { CRAFT_RULES, getRecipe } from './crafting-rules';
import type { InventoryEntry } from './inventory-rules';
import { xpRequiredForSkillRank } from './character-progression';
import { getWorldMapLayout } from './world-map-layout';
import { worldSpawnSite } from './world-terrain-field';

const layout = getWorldMapLayout('atlas');

function entry(
  itemKey: string,
  quantity: number,
  quality: number,
  slotIndex: number,
): InventoryEntry {
  return { itemKey, quantity, quality, durability: null, slotIndex };
}

function requireRecipe(id: string) {
  const recipe = getRecipe(id);
  if (!recipe) throw new Error(`receita ${id} ausente`);
  return recipe;
}

describe('posição das estações', () => {
  it('estações portáteis não têm lugar fixo e estão sempre ao alcance', () => {
    for (const station of PORTABLE_CRAFT_STATIONS) {
      expect(plazaStationPosition(layout, station)).toBeNull();
      expect(isWithinStationReach(layout, station, { x: 9_999, z: -9_999 })).toBe(true);
    }
  });

  it('a forja fica no anel da praça e só alcança quem está perto', () => {
    const forge = plazaStationPosition(layout, 'forja');
    expect(forge).not.toBeNull();
    if (!forge) return;
    const center = worldSpawnSite(layout).center;
    expect(Math.hypot(forge.x - center.x, forge.z - center.z)).toBeCloseTo(
      CRAFT_EXECUTION.PLAZA_STATION_RING_M,
    );
    expect(isWithinStationReach(layout, 'forja', { x: forge.x + 1, z: forge.z })).toBe(true);
    expect(
      isWithinStationReach(layout, 'forja', {
        x: forge.x + CRAFT_RULES.STATION_REACH_M + 1,
        z: forge.z,
      }),
    ).toBe(false);
  });
});

describe('planRecipeConsumption', () => {
  const axe = requireRecipe('machado_pedra');

  it('tira primeiro as pilhas de maior qualidade e guarda o resto', () => {
    const plan = planRecipeConsumption(
      [
        entry('pedra', 5, 20, 0),
        entry('pedra', 1, 60, 1),
        entry('galho', 4, 30, 2),
        entry('corda', 1, 40, 3),
      ],
      axe,
      1,
    );
    expect(plan.status).toBe('ok');
    if (plan.status !== 'ok') return;
    expect(plan.primaryItemKey).toBe('pedra');
    expect(plan.consumed[0]).toMatchObject({ itemKey: 'pedra', quantity: 1, quality: 60 });
    expect(plan.consumed[1]).toMatchObject({ itemKey: 'pedra', quantity: 1, quality: 20 });
    expect(plan.remaining).toEqual([entry('pedra', 4, 20, 0), entry('galho', 2, 30, 2)]);
  });

  it('avisa qual entrada falta', () => {
    const plan = planRecipeConsumption(
      [entry('pedra', 2, 20, 0), entry('galho', 2, 20, 1)],
      axe,
      1,
    );
    expect(plan).toEqual({ status: 'missing', match: 'corda' });
  });

  it('aceita etiqueta e multiplica pela fila', () => {
    const plank = requireRecipe('tabua');
    const plan = planRecipeConsumption(
      [entry('tora_pinheiro', 1, 30, 0), entry('tora_carvalho', 2, 50, 1)],
      plank,
      3,
    );
    expect(plan.status).toBe('ok');
    if (plan.status !== 'ok') return;
    expect(plan.primaryItemKey).toBe('tora_carvalho');
    expect(plan.remaining).toEqual([]);
  });
});

describe('applySkillXp', () => {
  it('sobe postos enquanto houver XP e guarda a sobra', () => {
    const needed = xpRequiredForSkillRank(0) + xpRequiredForSkillRank(1);
    expect(applySkillXp({ rank: 0, xp: 0 }, needed + 3)).toEqual({
      rank: 2,
      xp: 3,
      ranksGained: 2,
    });
  });

  it('não passa do posto máximo', () => {
    const capped = applySkillXp({ rank: CRAFT_EXECUTION.MAX_SKILL_RANK, xp: 0 }, 1_000_000);
    expect(capped.rank).toBe(CRAFT_EXECUTION.MAX_SKILL_RANK);
    expect(capped.ranksGained).toBe(0);
  });
});

describe('cascadeSkillXp', () => {
  it('reparte com o pai pela razão de cascata', () => {
    expect(cascadeSkillXp('smithing', 100)).toEqual([
      { skillId: 'smithing', xp: 100 },
      { skillId: 'crafting', xp: 65 },
    ]);
  });

  it('não dá nada sem XP ou para skill desconhecida', () => {
    expect(cascadeSkillXp('smithing', 0)).toEqual([]);
    expect(cascadeSkillXp('nao_existe', 50)).toEqual([]);
  });
});

describe('rollCraftOutputs', () => {
  const axe = requireRecipe('machado_pedra');
  const consumed = [{ itemKey: 'pedra', quantity: 2, quality: 50, weightKg: 1.5 }];

  it('sorte central e sem obra-prima dá a fórmula pura', () => {
    const outputs = rollCraftOutputs({
      recipe: axe,
      times: 2,
      consumed,
      skillRank: 10,
      stationBonus: 0,
      random: () => 0.5,
    });
    expect(outputs).toHaveLength(2);
    expect(outputs[0]).toEqual({
      itemKey: 'machado_pedra',
      quantity: 1,
      quality: 36,
      masterwork: false,
    });
  });

  it('obra-prima soma o bônus de qualidade', () => {
    const outputs = rollCraftOutputs({
      recipe: axe,
      times: 1,
      consumed,
      skillRank: 10,
      stationBonus: 0,
      random: () => 0,
    });
    expect(outputs[0]?.masterwork).toBe(true);
    expect(outputs[0]?.quality).toBe(31 + CRAFT_RULES.MASTERWORK_QUALITY_BONUS);
  });
});

describe('craftSkillXp e duração', () => {
  it('multiplica o XP pela fila', () => {
    const axe = requireRecipe('machado_pedra');
    expect(craftSkillXp(axe, 3, 'pedra', 0)).toBe(craftSkillXp(axe, 1, 'pedra', 0) * 3);
  });

  it('converte a fila em milissegundos', () => {
    expect(craftQueueDurationMs(6, 3)).toBe(18_000);
  });
});
