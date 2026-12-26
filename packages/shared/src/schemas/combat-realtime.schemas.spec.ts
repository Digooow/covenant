import { describe, expect, it } from 'vitest';
import {
  COMBAT_SOCKET_EVENTS,
  CombatAttackIntentSchema,
  CombatCreatureStateSchema,
  CombatDodgeIntentSchema,
  CombatDownedEventSchema,
  CombatGuardIntentSchema,
  CombatHitEventSchema,
  CombatRespawnedEventSchema,
  CombatSyncErrorSchema,
  CombatTelegraphEventSchema,
  CombatVitalsEventSchema,
} from './combat-realtime.schemas';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';

describe('combat-realtime.schemas', () => {
  it('expõe os nomes de evento esperados pelo protocolo', () => {
    expect(COMBAT_SOCKET_EVENTS.ATTACK).toBe('combat:attack');
    expect(COMBAT_SOCKET_EVENTS.GUARD).toBe('combat:guard');
    expect(COMBAT_SOCKET_EVENTS.DODGE).toBe('combat:dodge');
    expect(COMBAT_SOCKET_EVENTS.CREATURE_STATE).toBe('combat:creature-state');
    expect(COMBAT_SOCKET_EVENTS.TELEGRAPH).toBe('combat:telegraph');
    expect(COMBAT_SOCKET_EVENTS.HIT).toBe('combat:hit');
    expect(COMBAT_SOCKET_EVENTS.VITALS).toBe('combat:vitals');
    expect(COMBAT_SOCKET_EVENTS.DOWNED).toBe('combat:downed');
    expect(COMBAT_SOCKET_EVENTS.RESPAWNED).toBe('combat:respawned');
    expect(COMBAT_SOCKET_EVENTS.SYNC_ERROR).toBe('combat:sync-error');
  });

  it('valida intenções estritas e recusa campos extras', () => {
    expect(CombatAttackIntentSchema.safeParse({ targetId: 'mob:1:2:0:0' }).success).toBe(true);
    expect(
      CombatAttackIntentSchema.safeParse({ targetId: 'mob:1:2:0:0', yawRad: 1.2 }).success,
    ).toBe(true);
    expect(
      CombatAttackIntentSchema.safeParse({ targetId: 'mob:1:2:0:0', extra: true }).success,
    ).toBe(false);
    expect(CombatAttackIntentSchema.safeParse({ targetId: 'bad id!' }).success).toBe(false);

    expect(CombatGuardIntentSchema.safeParse({ active: true }).success).toBe(true);
    expect(CombatGuardIntentSchema.safeParse({ active: true, extra: 1 }).success).toBe(false);

    expect(CombatDodgeIntentSchema.safeParse({ dirX: 1, dirZ: 0 }).success).toBe(true);
    expect(CombatDodgeIntentSchema.safeParse({ dirX: 2, dirZ: 0 }).success).toBe(false);
    expect(CombatDodgeIntentSchema.safeParse({ dirX: 0, dirZ: -1, extra: 'x' }).success).toBe(
      false,
    );
  });

  it('valida eventos de saída do servidor', () => {
    const pos = { x: 100, y: 1, z: -200 };
    expect(
      CombatCreatureStateSchema.safeParse({
        creatureId: 'mob:0:0:0:0',
        archetypeId: 'saqueador_bruma',
        regionKey: '0:0',
        mapId: 'atlas',
        status: 'chase',
        hp: 46,
        maxHp: 60,
        position: pos,
        yawRad: 0.5,
        serverTimeMs: 1_000,
      }).success,
    ).toBe(true);

    expect(
      CombatTelegraphEventSchema.safeParse({
        creatureId: 'mob:0:0:0:0',
        archetypeId: 'saqueador_bruma',
        targetAccountId: ACCOUNT_ID,
        regionKey: '0:0',
        position: pos,
        targetPosition: pos,
        radiusM: 2,
        startsAtMs: 1_000,
        landsAtMs: 1_500,
        durationMs: 500,
        kind: 'melee',
      }).success,
    ).toBe(true);

    expect(
      CombatHitEventSchema.safeParse({
        attackerId: ACCOUNT_ID,
        attackerKind: 'player',
        targetId: 'mob:0:0:0:0',
        targetKind: 'creature',
        damage: 14,
        isCrit: false,
        guarded: false,
        hpAfter: 46,
        targetDefeated: false,
        serverTimeMs: 1_100,
      }).success,
    ).toBe(true);

    expect(
      CombatVitalsEventSchema.safeParse({
        hpCurrent: 148,
        hpMax: 160,
        staminaCurrent: 117,
        staminaMax: 125,
        state: 'combat',
        guarding: false,
        dodgeActive: true,
        serverTimeMs: 1_100,
      }).success,
    ).toBe(true);

    expect(
      CombatDownedEventSchema.safeParse({
        accountId: ACCOUNT_ID,
        respawnAtMs: 4_100,
        durationMs: 3_000,
        serverTimeMs: 1_100,
      }).success,
    ).toBe(true);

    expect(
      CombatRespawnedEventSchema.safeParse({
        accountId: ACCOUNT_ID,
        mapId: 'atlas',
        position: pos,
        hpCurrent: 80,
        hpMax: 160,
        serverTimeMs: 4_100,
      }).success,
    ).toBe(true);

    expect(
      CombatSyncErrorSchema.safeParse({
        code: 'unknown_target',
        message: 'Alvo desconhecido.',
      }).success,
    ).toBe(true);
    expect(
      CombatSyncErrorSchema.safeParse({
        code: 'unknown_target',
        message: 'Alvo desconhecido.',
        extra: 1,
      }).success,
    ).toBe(false);
  });
});
