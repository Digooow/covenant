import { describe, expect, it } from 'vitest';
import { CraftPendingStateSchema, CraftStartRequestSchema } from './crafting.schemas';

const CHARACTER_ID = '6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60';

describe('crafting.schemas', () => {
  it('aceita um pedido de criação válido', () => {
    const parsed = CraftStartRequestSchema.safeParse({
      characterId: CHARACTER_ID,
      recipeId: 'machado_pedra',
      times: 3,
    });
    expect(parsed.success).toBe(true);
  });

  it('recusa fila acima do limite e campos extras', () => {
    expect(
      CraftStartRequestSchema.safeParse({ characterId: CHARACTER_ID, recipeId: 'x', times: 11 })
        .success,
    ).toBe(false);
    expect(
      CraftStartRequestSchema.safeParse({
        characterId: CHARACTER_ID,
        recipeId: 'x',
        times: 1,
        quality: 100,
      }).success,
    ).toBe(false);
  });

  it('lê de volta o estado pendente guardado no Redis', () => {
    const state = {
      characterId: CHARACTER_ID,
      recipeId: 'tabua',
      times: 2,
      startedAtMs: 1_000,
      endsAtMs: 9_000,
    };
    expect(CraftPendingStateSchema.parse(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });
});
