import { describe, expect, it } from 'vitest';
import {
  GATHER_ERROR_CODES,
  GatherCancelIntentSchema,
  GatherCancelledEventSchema,
  GatherDoneEventSchema,
  GatherErrorSchema,
  GatherProgressEventSchema,
  GatherStartIntentSchema,
  ResourceStateEventSchema,
} from './gather.schemas';

const CHARACTER_ID = '660e8400-e29b-41d4-a716-446655440000';
const NODE_ID = 'g:12:-4:2';

describe('gather.schemas', () => {
  it('aceita intents válidos e rejeita campos extras (.strict())', () => {
    expect(GatherStartIntentSchema.parse({ characterId: CHARACTER_ID, nodeId: NODE_ID })).toEqual({
      characterId: CHARACTER_ID,
      nodeId: NODE_ID,
    });
    expect(
      GatherStartIntentSchema.safeParse({
        characterId: CHARACTER_ID,
        nodeId: NODE_ID,
        extra: true,
      }).success,
    ).toBe(false);
    expect(
      GatherCancelIntentSchema.safeParse({
        characterId: CHARACTER_ID,
        nodeId: 'invalid',
      }).success,
    ).toBe(false);
  });

  it('valida eventos de progresso, conclusão, cancelamento, estado e erro', () => {
    expect(
      GatherProgressEventSchema.parse({
        nodeId: NODE_ID,
        itemId: 'minerio_ferro',
        rarity: 'raro',
        startedAtMs: 1_000,
        endsAtMs: 7_250,
        durationMs: 6_250,
        staminaCost: 15,
      }).rarity,
    ).toBe('raro');

    expect(
      GatherDoneEventSchema.safeParse({
        nodeId: NODE_ID,
        itemId: 'minerio_ferro',
        quantity: 2,
        quality: 65,
        rarity: 'raro',
        respawnAtMs: 907_250,
        skillGains: [
          {
            skillId: 'mining',
            label: 'Mineração',
            xpAdded: 45,
            ranksGained: 1,
            newRank: 1,
          },
        ],
        inventoryVersion: 5,
      }).success,
    ).toBe(true);

    expect(
      GatherDoneEventSchema.safeParse({
        nodeId: NODE_ID,
        itemId: 'minerio_ferro',
        quantity: 1,
        quality: 101,
        rarity: 'raro',
        respawnAtMs: 907_250,
        skillGains: [],
        inventoryVersion: 5,
      }).success,
    ).toBe(false);

    expect(GatherCancelledEventSchema.parse({ nodeId: NODE_ID, cancelled: true })).toEqual({
      nodeId: NODE_ID,
      cancelled: true,
    });

    expect(
      ResourceStateEventSchema.parse({
        nodeId: NODE_ID,
        regionKey: '0:0',
        available: false,
        respawnAtMs: 907_250,
      }).available,
    ).toBe(false);

    expect(GatherErrorSchema.parse({ code: GATHER_ERROR_CODES[0], message: 'Inválido' }).code).toBe(
      'invalid_request',
    );
  });
});
