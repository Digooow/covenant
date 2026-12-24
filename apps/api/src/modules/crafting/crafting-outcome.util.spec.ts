import { INVENTORY_RULES, type InventoryEntry } from '@covenant/shared';
import {
  craftFailure,
  craftOk,
  grantCraftedOutputs,
  secureRandom,
} from './crafting-outcome.util';

const CREATOR_ID = '660e8400-e29b-41d4-a716-446655440000';

function entry(itemKey: string, slotIndex: number): InventoryEntry {
  return { itemKey, quantity: 1, quality: 30, durability: null, slotIndex };
}

describe('crafting-outcome.util', () => {
  it('monta resultado de sucesso e de erro com mensagem em pt-BR', () => {
    expect(craftOk(3)).toEqual({ kind: 'ok', value: 3 });
    expect(craftFailure('too_far')).toEqual({
      kind: 'error',
      error: {
        code: 'too_far',
        message: 'Chegue mais perto da estação de trabalho.',
      },
    });
  });

  it('sorteia sempre dentro de [0, 1)', () => {
    for (let index = 0; index < 50; index += 1) {
      const value = secureRandom();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('assina item único com o personagem e empilha material sem assinatura', () => {
    const entries = grantCraftedOutputs(
      [],
      [
        {
          itemKey: 'machado_pedra',
          quantity: 1,
          quality: 40,
          masterwork: false,
        },
        { itemKey: 'tabua', quantity: 4, quality: 40, masterwork: false },
      ],
      CREATOR_ID,
    );
    expect(entries).not.toBeNull();
    const axe = entries?.find((item) => item.itemKey === 'machado_pedra');
    const plank = entries?.find((item) => item.itemKey === 'tabua');
    expect(axe?.creatorCharacterId).toBe(CREATOR_ID);
    expect(plank?.creatorCharacterId).toBeNull();
    expect(plank?.quantity).toBe(4);
  });

  it('devolve null quando a mochila está cheia', () => {
    const full = Array.from(
      { length: INVENTORY_RULES.BACKPACK_SLOTS },
      (_, index) => entry('machado_pedra', index),
    );
    expect(
      grantCraftedOutputs(
        full,
        [
          {
            itemKey: 'machado_pedra',
            quantity: 1,
            quality: 40,
            masterwork: false,
          },
        ],
        CREATOR_ID,
      ),
    ).toBeNull();
  });
});
