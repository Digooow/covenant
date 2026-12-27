import { describe, expect, it } from 'vitest';
import { FIXED_REGION } from '../domain/world-region-objects';
import {
  WORLD_OBJECT_CHANGES_PAGE_SIZE,
  WorldObjectChangesPageSchema,
  WorldObjectChangesQuerySchema,
  WorldObjectCutIntentSchema,
  WorldRegionParamsSchema,
} from './world-objects.schemas';

const CHANGE = { objectId: '68:60:100:200', cutAtMs: 1, regrowAtMs: 2 };

describe('contratos dos objetos fixos', () => {
  it('aceita só o número de um objeto e nada além dele no pedido de corte', () => {
    const intent = { mapId: 'atlas', objectId: CHANGE.objectId };
    expect(WorldObjectCutIntentSchema.safeParse(intent).success).toBe(true);
    expect(WorldObjectCutIntentSchema.safeParse({ ...intent, scale: 9 }).success).toBe(false);
    expect(WorldObjectCutIntentSchema.safeParse({ ...intent, objectId: 'x' }).success).toBe(false);
  });

  it('só conhece as regiões assadas', () => {
    expect(WorldRegionParamsSchema.safeParse({ regionId: FIXED_REGION.id }).success).toBe(true);
    expect(WorldRegionParamsSchema.safeParse({ regionId: '../segredo' }).success).toBe(false);
    expect(WorldObjectChangesQuerySchema.safeParse({}).success).toBe(true);
  });

  it('limita a página de mudanças', () => {
    const page = (count: number) => ({
      changes: Array.from({ length: count }, () => CHANGE),
      nextAfter: null,
      serverNowMs: 1,
    });
    const max = WORLD_OBJECT_CHANGES_PAGE_SIZE;
    expect(WorldObjectChangesPageSchema.safeParse(page(max)).success).toBe(true);
    expect(WorldObjectChangesPageSchema.safeParse(page(max + 1)).success).toBe(false);
  });
});
