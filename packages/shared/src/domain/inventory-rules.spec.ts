import { describe, expect, it } from 'vitest';
import { CHARACTER_ORIGINS } from './character-presets';
import { ITEM_DEFS, getItemDef, toolTierRank } from './item-catalog';
import {
  INVENTORY_RULES,
  type InventoryEntry,
  addItemToInventory,
  buildStarterInventory,
  computeCarryLoadKg,
  durabilityMaxAfterRepairs,
  isOverloaded,
  loadSpeedFactor,
} from './inventory-rules';

function entriesOf(result: ReturnType<typeof addItemToInventory>): readonly InventoryEntry[] {
  if (result.status !== 'ok') throw new Error('esperava inventário válido');
  return result.entries;
}

describe('item-catalog', () => {
  it('tem chaves únicas e todo item do kit inicial das origens', () => {
    const keys = ITEM_DEFS.map((item) => item.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const origin of CHARACTER_ORIGINS) {
      for (const item of origin.starterKit) expect(getItemDef(item.key)).toBeDefined();
    }
  });

  it('empilháveis não têm durabilidade e únicos têm', () => {
    for (const item of ITEM_DEFS) {
      if (item.maxStack > 1) expect(item.durabilityMax).toBe(0);
      if (item.category === 'ferramenta') expect(item.durabilityMax).toBeGreaterThan(0);
    }
  });

  it('ordena os níveis de ferramenta', () => {
    expect(toolTierRank(getItemDef('machado_pedra')!)).toBe(0);
    expect(toolTierRank(getItemDef('machado_aco')!)).toBe(3);
    expect(toolTierRank(getItemDef('tabua')!)).toBe(-1);
  });
});

describe('inventory-rules', () => {
  it('empilha por item e faixa de qualidade com média ponderada', () => {
    const first = entriesOf(
      addItemToInventory([], { itemKey: 'tora_carvalho', quantity: 10, quality: 30 }),
    );
    const merged = entriesOf(
      addItemToInventory(first, { itemKey: 'tora_carvalho', quantity: 5, quality: 40 }),
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ quantity: 15, quality: 33, durability: null, slotIndex: 0 });
  });

  it('separa pilhas de faixas diferentes', () => {
    const first = entriesOf(
      addItemToInventory([], { itemKey: 'tora_carvalho', quantity: 2, quality: 15 }),
    );
    const next = entriesOf(
      addItemToInventory(first, { itemKey: 'tora_carvalho', quantity: 2, quality: 70 }),
    );
    expect(next.map((entry) => entry.slotIndex)).toEqual([0, 1]);
  });

  it('divide em várias pilhas quando passa da pilha máxima', () => {
    const result = addItemToInventory([], { itemKey: 'galho', quantity: 250, quality: 10 });
    expect(entriesOf(result).map((entry) => entry.quantity)).toEqual([100, 100, 50]);
  });

  it('itens únicos ocupam um espaço cada com durabilidade cheia', () => {
    const result = addItemToInventory([], { itemKey: 'machado_ferro', quantity: 2, quality: 50 });
    const entries = entriesOf(result);
    expect(entries).toHaveLength(2);
    expect(entries[0]?.durability).toBe(getItemDef('machado_ferro')?.durabilityMax);
  });

  it('devolve o que não couber na mochila', () => {
    const result = addItemToInventory(
      [],
      { itemKey: 'machado_pedra', quantity: 3, quality: 20 },
      2,
    );
    expect(result).toMatchObject({ status: 'ok', added: 2, overflow: 1 });
  });

  it('recusa item que não existe no catálogo', () => {
    expect(addItemToInventory([], { itemKey: 'nao_existe', quantity: 1, quality: 1 })).toEqual({
      status: 'unknown_item',
      itemKey: 'nao_existe',
    });
  });

  it('monta o kit inicial de cada origem com o peso esperado', () => {
    const entries = buildStarterInventory('settler');
    expect(entries.map((entry) => entry.itemKey)).toEqual([
      'settler_garb',
      'leather_canteen',
      'travel_ration',
      'rustic_multitool',
    ]);
    expect(entries.every((entry) => entry.quality === INVENTORY_RULES.STARTER_QUALITY)).toBe(true);
    expect(computeCarryLoadKg(entries)).toBeCloseTo(4.2, 6);
  });

  it('reduz a velocidade com peso, como no exemplo do GDD', () => {
    expect(loadSpeedFactor(40, 43.5)).toBe(1);
    expect(loadSpeedFactor(50, 43.5)).toBeCloseTo(0.7, 2);
    expect(loadSpeedFactor(500, 43.5)).toBe(0.5);
    expect(isOverloaded(65.3, 43.5)).toBe(true);
    expect(isOverloaded(65, 43.5)).toBe(false);
  });

  it('perde durabilidade máxima a cada reparo', () => {
    expect(durabilityMaxAfterRepairs(120, 0)).toBe(120);
    expect(durabilityMaxAfterRepairs(120, 5)).toBe(93);
  });
});
