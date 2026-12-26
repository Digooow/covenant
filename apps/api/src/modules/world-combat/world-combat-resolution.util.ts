import {
  COMBAT_REALTIME,
  COMBAT_SOCKET_EVENTS,
  type CombatAttackIntent,
  type CombatSyncErrorCode,
  WORLD_COMBAT_DEFAULT_SKILL_ID,
  WORLD_COMBAT_GUARD_SKILL_ID,
  type WorldMapLayout,
  computeAttackCooldownMs,
  computeCombatDefense,
  computeCritChance,
  computeMeleePower,
  computeRealtimeDamage,
  isDodgeInvulnerable,
  isInsidePlaza,
  isTargetInMeleeArc,
} from '@covenant/shared';
import {
  buildPlayerVitalsEvent,
  buildCreatureStateEvent,
  isPlayerTargetable,
} from './world-combat-creature.util';
import {
  type PersistCombatPlayerFn,
  awardCreatureKillXp,
} from './world-combat-player.util';
import {
  type CombatActionResult,
  type CombatCreatureRuntime,
  type CombatEventEmitter,
  type CombatPlayerRuntime,
  type CombatRegionRuntime,
  combatSyncError,
} from './world-combat.types';

export function validatePlayerAttack(params: {
  readonly player: CombatPlayerRuntime;
  readonly region: CombatRegionRuntime;
  readonly intent: CombatAttackIntent;
  readonly target: CombatCreatureRuntime | null;
  readonly nowMs: number;
}): CombatSyncErrorCode | null {
  const { player, region, intent, target, nowMs } = params;
  if (player.state === 'downed') return 'downed';
  if (player.freeFlight) return 'free_flight';
  if (isInsidePlaza(region.layout, player.position)) return 'safe_zone';
  if (!target || target.status === 'dead' || target.hp <= 0) {
    return 'unknown_target';
  }
  if (target.regionKey !== player.regionKey || target.mapId !== player.mapId) {
    return 'wrong_region';
  }
  const cooldownMs = computeAttackCooldownMs(player.attributes.dexterity);
  if (player.lastAttackAtMs > 0 && nowMs - player.lastAttackAtMs < cooldownMs) {
    return 'cooldown';
  }
  if (player.staminaCurrent < COMBAT_REALTIME.ATTACK_STAMINA_COST) {
    return 'insufficient_stamina';
  }
  const inArc = isTargetInMeleeArc({
    layout: region.layout,
    origin: player.position,
    yawRad: intent.yawRad ?? player.yawRad,
    target: target.position,
    rangeM: COMBAT_REALTIME.MELEE_RANGE_M,
    arcDeg: COMBAT_REALTIME.MELEE_ARC_DEG,
  });
  return inArc ? null : 'out_of_range';
}

function emitCombatHit(params: {
  readonly emitter: CombatEventEmitter | null;
  readonly mapId: CombatCreatureRuntime['mapId'];
  readonly regionKey: string;
  readonly attackerId: string;
  readonly attackerKind: 'player' | 'creature';
  readonly targetId: string;
  readonly targetKind: 'player' | 'creature';
  readonly damage: number;
  readonly isCrit: boolean;
  readonly guarded: boolean;
  readonly hpAfter: number;
  readonly targetDefeated: boolean;
  readonly nowMs: number;
}): void {
  const { emitter, mapId, regionKey, nowMs, ...rest } = params;
  emitter?.toRegion(mapId, regionKey, COMBAT_SOCKET_EVENTS.HIT, {
    ...rest,
    serverTimeMs: nowMs,
  });
}

function markPlayerDowned(
  target: CombatPlayerRuntime,
  nowMs: number,
  emitter: CombatEventEmitter | null,
  persist: PersistCombatPlayerFn,
): void {
  target.state = 'downed';
  target.guarding = false;
  target.downedUntilMs = nowMs + COMBAT_REALTIME.DOWNED_DURATION_MS;
  emitter?.toRegion(
    target.mapId,
    target.regionKey,
    COMBAT_SOCKET_EVENTS.DOWNED,
    {
      accountId: target.accountId,
      respawnAtMs: target.downedUntilMs,
      durationMs: COMBAT_REALTIME.DOWNED_DURATION_MS,
      serverTimeMs: nowMs,
    },
  );
  persist(target);
}

function markPlayerAttackSpent(
  player: CombatPlayerRuntime,
  nowMs: number,
): void {
  player.staminaCurrent = Math.max(
    0,
    player.staminaCurrent - COMBAT_REALTIME.ATTACK_STAMINA_COST,
  );
  player.lastStaminaSpendMs = nowMs;
  player.lastAttackAtMs = nowMs;
  player.lastCombatAtMs = nowMs;
  player.state = 'combat';
  player.dirtyVitals = true;
  player.lastSkillId = WORLD_COMBAT_DEFAULT_SKILL_ID;
}

export function executePlayerHit(params: {
  readonly player: CombatPlayerRuntime;
  readonly creature: CombatCreatureRuntime;
  readonly nowMs: number;
  readonly critRoll: () => number;
  readonly players: ReadonlyMap<string, CombatPlayerRuntime>;
  readonly emitter: CombatEventEmitter | null;
  readonly persist: PersistCombatPlayerFn;
}): { readonly damage: number; readonly defeated: boolean } {
  const { player, creature, nowMs, critRoll, players, emitter, persist } =
    params;
  const power = computeMeleePower(
    player.weaponPower,
    player.attributes.physique,
  );
  const isCrit = critRoll() < computeCritChance(player.attributes.perception);
  const damage = computeRealtimeDamage({
    power,
    defense: creature.spec.defense,
    isCrit,
    guarded: false,
  });
  markPlayerAttackSpent(player, nowMs);
  creature.hp = Math.max(0, creature.hp - damage);
  creature.contributors.set(
    player.accountId,
    (creature.contributors.get(player.accountId) ?? 0) + damage,
  );
  const defeated = creature.hp === 0;
  emitCombatHit({
    emitter,
    mapId: creature.mapId,
    regionKey: creature.regionKey,
    attackerId: player.accountId,
    attackerKind: 'player',
    targetId: creature.creatureId,
    targetKind: 'creature',
    damage,
    isCrit,
    guarded: false,
    hpAfter: creature.hp,
    targetDefeated: defeated,
    nowMs,
  });
  emitter?.toPlayer(
    player.socketId,
    COMBAT_SOCKET_EVENTS.VITALS,
    buildPlayerVitalsEvent(player, nowMs),
  );
  if (defeated && creature.status !== 'dead') {
    creature.status = 'dead';
    creature.respawnAtMs = nowMs + COMBAT_REALTIME.CREATURE_RESPAWN_MS;
    creature.targetAccountId = null;
    awardCreatureKillXp(creature, players, persist);
  }
  return { damage, defeated };
}

function applyGuardStaminaDrain(
  target: CombatPlayerRuntime,
  unmitigated: number,
  damage: number,
  nowMs: number,
): void {
  const avoided = Math.max(0, unmitigated - damage);
  target.staminaCurrent = Math.max(0, target.staminaCurrent - avoided * 0.5);
  target.lastStaminaSpendMs = nowMs;
  target.lastSkillId = WORLD_COMBAT_GUARD_SKILL_ID;
  if (target.staminaCurrent <= 0) target.guarding = false;
}

export function applyIncomingPlayerHit(params: {
  readonly creature: CombatCreatureRuntime;
  readonly target: CombatPlayerRuntime;
  readonly layout: WorldMapLayout;
  readonly nowMs: number;
  readonly emitter: CombatEventEmitter | null;
  readonly persist: PersistCombatPlayerFn;
}): boolean {
  const { creature, target, layout, nowMs, emitter, persist } = params;
  if (!isPlayerTargetable(layout, target)) return false;
  if (isDodgeInvulnerable(target.dodgeStartedAtMs, nowMs)) return false;

  const defense = computeCombatDefense(
    target.armorDefense,
    target.attributes.physique,
  );
  const guarded = target.guarding;
  const unmitigated = computeRealtimeDamage({
    power: creature.spec.power,
    defense,
    isCrit: false,
    guarded: false,
  });
  const damage = guarded
    ? computeRealtimeDamage({
        power: creature.spec.power,
        defense,
        isCrit: false,
        guarded: true,
      })
    : unmitigated;
  if (guarded) applyGuardStaminaDrain(target, unmitigated, damage, nowMs);
  target.hpCurrent = Math.max(0, target.hpCurrent - damage);
  target.state = 'combat';
  target.lastCombatAtMs = nowMs;
  target.dirtyVitals = true;

  const defeated = target.hpCurrent === 0;
  emitCombatHit({
    emitter,
    mapId: creature.mapId,
    regionKey: creature.regionKey,
    attackerId: creature.creatureId,
    attackerKind: 'creature',
    targetId: target.accountId,
    targetKind: 'player',
    damage,
    isCrit: false,
    guarded,
    hpAfter: target.hpCurrent,
    targetDefeated: defeated,
    nowMs,
  });
  if (defeated) markPlayerDowned(target, nowMs, emitter, persist);
  emitter?.toPlayer(
    target.socketId,
    COMBAT_SOCKET_EVENTS.VITALS,
    buildPlayerVitalsEvent(target, nowMs),
  );
  return true;
}

export function resolveAttackIntent(params: {
  readonly player: CombatPlayerRuntime | undefined;
  readonly region: CombatRegionRuntime | null;
  readonly target: CombatCreatureRuntime | null;
  readonly intent: CombatAttackIntent;
  readonly nowMs: number;
  readonly critRoll: () => number;
  readonly players: ReadonlyMap<string, CombatPlayerRuntime>;
  readonly emitter: CombatEventEmitter | null;
  readonly persist: PersistCombatPlayerFn;
}): CombatActionResult {
  const {
    player,
    region,
    target,
    intent,
    nowMs,
    critRoll,
    players,
    emitter,
    persist,
  } = params;
  if (!player) return { ok: false, error: combatSyncError('not_in_world') };
  if (!region) return { ok: false, error: combatSyncError('unknown_target') };
  const err = validatePlayerAttack({ player, region, intent, target, nowMs });
  if (err || !target)
    return { ok: false, error: combatSyncError(err ?? 'unknown_target') };
  executePlayerHit({
    player,
    creature: target,
    nowMs,
    critRoll,
    players,
    emitter,
    persist,
  });
  emitter?.toRegion(
    target.mapId,
    target.regionKey,
    COMBAT_SOCKET_EVENTS.CREATURE_STATE,
    buildCreatureStateEvent(target, nowMs),
  );
  return { ok: true };
}
