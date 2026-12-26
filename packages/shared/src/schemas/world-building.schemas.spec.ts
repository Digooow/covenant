import { describe, expect, it } from 'vitest';
import {
  BuildErrorEventSchema,
  BuildMoveIntentSchema,
  BuildPlaceIntentSchema,
  BuildRemoveIntentSchema,
  BuildStateEventSchema,
  WORLD_BUILDING_SOCKET_EVENTS,
} from './world-building.schemas';

const VALID_UUID = '11111111-1111-4111-8111-111111111111';

describe('world-building.schemas', () => {
  it('defines canonical build socket event names', () => {
    expect(WORLD_BUILDING_SOCKET_EVENTS).toEqual({
      PLACE: 'build:place',
      MOVE: 'build:move',
      REMOVE: 'build:remove',
      STATE: 'build:state',
      ERROR: 'build:error',
    });
  });

  it('validates strict BuildPlaceIntentSchema and defaults yawRad to 0', () => {
    const parsed = BuildPlaceIntentSchema.parse({
      mapId: 'atlas',
      mode: 'player',
      blueprintId: 'casa_basica',
      snapMode: 'hex',
      position: { x: 10, y: 1, z: -5 },
    });
    expect(parsed.yawRad).toBe(0);

    const extraField = BuildPlaceIntentSchema.safeParse({
      mapId: 'atlas',
      mode: 'player',
      blueprintId: 'casa_basica',
      snapMode: 'hex',
      position: { x: 10, y: 1, z: -5 },
      extra: true,
    });
    expect(extraField.success).toBe(false);

    const extraNested = BuildPlaceIntentSchema.safeParse({
      mapId: 'atlas',
      mode: 'player',
      blueprintId: 'casa_basica',
      snapMode: 'hex',
      position: { x: 10, y: 1, z: -5, hack: 1 },
    });
    expect(extraNested.success).toBe(false);
  });

  it('validates BuildMoveIntentSchema and BuildRemoveIntentSchema', () => {
    expect(
      BuildMoveIntentSchema.safeParse({
        mapId: 'atlas',
        placementId: 'bld_01',
        mode: 'creator',
        snapMode: 'subhex',
        position: { x: 2, y: 0, z: 3 },
        yawRad: Math.PI / 2,
      }).success,
    ).toBe(true);

    expect(
      BuildRemoveIntentSchema.safeParse({
        mapId: 'atlas',
        placementId: 'bld_01',
        mode: 'player',
      }).success,
    ).toBe(true);

    expect(
      BuildRemoveIntentSchema.safeParse({
        mapId: 'atlas',
        placementId: 'bad id!',
        mode: 'player',
      }).success,
    ).toBe(false);
  });

  it('validates BuildStateEventSchema and BuildErrorEventSchema', () => {
    const stateResult = BuildStateEventSchema.safeParse({
      action: 'placed',
      mapId: 'atlas',
      placementId: 'bld_01',
      placement: {
        placementId: 'bld_01',
        mapId: 'atlas',
        blueprintId: 'trigo_alvor',
        ownerAccountId: VALID_UUID,
        mode: 'player',
        snapMode: 'free',
        position: { x: 1, y: 2, z: 3 },
        yawRad: 0,
        placedAtMs: 1000,
        updatedAtMs: 1000,
      },
      serverTimeMs: 1005,
    });
    expect(stateResult.success).toBe(true);

    const errResult = BuildErrorEventSchema.safeParse({
      reason: 'demolition_protected',
      message: 'Marco fundador protegido.',
      placementId: 'bld_01',
      blueprintId: 'marco_fundador',
      serverTimeMs: 1005,
    });
    expect(errResult.success).toBe(true);
  });
});
