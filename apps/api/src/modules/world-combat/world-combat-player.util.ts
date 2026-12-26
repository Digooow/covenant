import {
  COMBAT_REALTIME,
  COMBAT_SOCKET_EVENTS,
  type CombatDodgeIntent,
  type CombatGuardIntent,
  WORLD_COMBAT_DEFAULT_SKILL_ID,
  applySkillTrainingAction,
  combatRegionCoords,
  combatRegionKey,
  createInitialTrainingState,
  getWorldMapLayout,
  worldSpawnPosition,
  xpRequiredForSkillRank,
} from '@covenant/shared';
import {
  advancePlayerStamina,
  buildPlayerVitalsEvent,
  resetCreatureTelegraph,
} from './world-combat-creature.util';
import {
  type CombatActionResult,
  type CombatCreatureRuntime,
  type CombatEventEmitter,
  type CombatPlayerRuntime,
  type CombatRegionRuntime,
  combatSyncError,
} from './world-combat.types';

export type PersistCombatPlayerFn = (
  player: CombatPlayerRuntime,
  training?: ReturnType<typeof applySkillTrainingAction> | null,
) => void;

export function buildTrainingFromPlayer(player: CombatPlayerRuntime) {
  const base = createInitialTrainingState(player.attributes, 0);
  const skills = { ...base.skills };
  for (const entry of player.skills.values()) {
    skills[entry.skillId] = {
      rank: entry.rank,
      xp: entry.xp,
      xpToNext: xpRequiredForSkillRank(entry.rank),
    };
  }
  return { ...base, skills };
}

export function applySkillXpToPlayer(
  player: CombatPlayerRuntime,
  skillId: string,
  xpReward: number,
  persist: PersistCombatPlayerFn,
): ReturnType<typeof applySkillTrainingAction> {
  const training = applySkillTrainingAction(
    buildTrainingFromPlayer(player),
    skillId,
    xpReward,
  );
  for (const gain of training.skillGains) {
    const next = training.nextState.skills[gain.skillId];
    if (!next) continue;
    player.skills.set(gain.skillId, {
      skillId: gain.skillId,
      rank: next.rank,
      xp: next.xp,
    });
  }
  player.dirtyVitals = false;
  persist(player, training);
  return training;
}

export function awardCreatureKillXp(
  creature: CombatCreatureRuntime,
  players: ReadonlyMap<string, CombatPlayerRuntime>,
  persist: PersistCombatPlayerFn,
): void {
  const contributors = [...creature.contributors.keys()];
  creature.contributors.clear();
  for (const accountId of contributors) {
    const player = players.get(accountId);
    if (!player) continue;
    const skillId = player.lastSkillId || WORLD_COMBAT_DEFAULT_SKILL_ID;
    applySkillXpToPlayer(player, skillId, creature.spec.xpReward, persist);
  }
}

export function checkActionablePlayer(
  player: CombatPlayerRuntime | undefined,
): CombatActionResult | null {
  if (!player) return { ok: false, error: combatSyncError('not_in_world') };
  if (player.state === 'downed') {
    return { ok: false, error: combatSyncError('downed') };
  }
  if (player.freeFlight) {
    return { ok: false, error: combatSyncError('free_flight') };
  }
  return null;
}

export function applyPlayerGuardIntent(
  player: CombatPlayerRuntime | undefined,
  intent: CombatGuardIntent,
  nowMs: number,
  emitter: CombatEventEmitter | null,
): CombatActionResult {
  const blocked = checkActionablePlayer(player);
  if (blocked || !player) return blocked ?? { ok: false };
  if (intent.active && player.staminaCurrent <= 0) {
    return { ok: false, error: combatSyncError('insufficient_stamina') };
  }
  player.guarding = intent.active;
  emitter?.toPlayer(
    player.socketId,
    COMBAT_SOCKET_EVENTS.VITALS,
    buildPlayerVitalsEvent(player, nowMs),
  );
  return { ok: true };
}

export function applyPlayerDodgeIntent(
  player: CombatPlayerRuntime | undefined,
  _intent: CombatDodgeIntent,
  nowMs: number,
  emitter: CombatEventEmitter | null,
): CombatActionResult {
  const blocked = checkActionablePlayer(player);
  if (blocked || !player) return blocked ?? { ok: false };
  if (
    player.dodgeStartedAtMs !== null &&
    nowMs - player.dodgeStartedAtMs < COMBAT_REALTIME.DODGE_IFRAME_MS
  ) {
    return { ok: false, error: combatSyncError('cooldown') };
  }
  if (player.staminaCurrent < COMBAT_REALTIME.DODGE_STAMINA_COST) {
    return { ok: false, error: combatSyncError('insufficient_stamina') };
  }
  player.staminaCurrent -= COMBAT_REALTIME.DODGE_STAMINA_COST;
  player.lastStaminaSpendMs = nowMs;
  player.dodgeStartedAtMs = nowMs;
  player.dirtyVitals = true;
  emitter?.toPlayer(
    player.socketId,
    COMBAT_SOCKET_EVENTS.VITALS,
    buildPlayerVitalsEvent(player, nowMs),
  );
  return { ok: true };
}

export function respawnCombatPlayer(params: {
  readonly player: CombatPlayerRuntime;
  readonly regions: Iterable<CombatRegionRuntime>;
  readonly nowMs: number;
  readonly emitter: CombatEventEmitter | null;
  readonly persist: PersistCombatPlayerFn;
}): void {
  const { player, regions, nowMs, emitter, persist } = params;
  const layout = getWorldMapLayout(player.mapId);
  const spawn = worldSpawnPosition(layout);
  const coords = combatRegionCoords(layout, spawn);
  player.position = { ...spawn };
  player.regionKey = combatRegionKey(coords.regionX, coords.regionZ);
  player.hpCurrent = Math.max(
    1,
    Math.round(player.hpMax * COMBAT_REALTIME.RESPAWN_HP_RATIO),
  );
  player.state = 'free';
  player.guarding = false;
  player.downedUntilMs = null;
  player.dirtyVitals = true;
  for (const region of regions) {
    for (const creature of region.creatures.values()) {
      if (creature.targetAccountId !== player.accountId) continue;
      creature.targetAccountId = null;
      creature.status = 'leash';
      resetCreatureTelegraph(creature);
    }
  }
  emitter?.toRegion(
    player.mapId,
    player.regionKey,
    COMBAT_SOCKET_EVENTS.RESPAWNED,
    {
      accountId: player.accountId,
      mapId: player.mapId,
      position: { ...spawn },
      hpCurrent: player.hpCurrent,
      hpMax: player.hpMax,
      serverTimeMs: nowMs,
    },
  );
  emitter?.toPlayer(
    player.socketId,
    COMBAT_SOCKET_EVENTS.VITALS,
    buildPlayerVitalsEvent(player, nowMs),
  );
  persist(player);
}

export function stepPlayersTick(params: {
  readonly players: Iterable<CombatPlayerRuntime>;
  readonly regions: Iterable<CombatRegionRuntime>;
  readonly dtSec: number;
  readonly nowMs: number;
  readonly emitter: CombatEventEmitter | null;
  readonly persist: PersistCombatPlayerFn;
  readonly removeAndFlush: (player: CombatPlayerRuntime) => void;
}): void {
  const { players, regions, dtSec, nowMs, emitter, persist, removeAndFlush } =
    params;
  const expired: CombatPlayerRuntime[] = [];
  for (const player of players) {
    if (
      player.disconnectedAtMs !== null &&
      nowMs - player.disconnectedAtMs >= COMBAT_REALTIME.DISCONNECT_LINGER_MS
    ) {
      expired.push(player);
      continue;
    }
    if (
      player.state === 'downed' &&
      player.downedUntilMs !== null &&
      nowMs >= player.downedUntilMs
    ) {
      respawnCombatPlayer({ player, regions, nowMs, emitter, persist });
      continue;
    }
    const changed = advancePlayerStamina(player, dtSec, nowMs);
    if (
      player.state === 'combat' &&
      nowMs - player.lastCombatAtMs >= COMBAT_REALTIME.COMBAT_TIMEOUT_MS
    ) {
      player.state = 'free';
      player.guarding = false;
      persist(player);
    }
    if (changed) {
      emitter?.toPlayer(
        player.socketId,
        COMBAT_SOCKET_EVENTS.VITALS,
        buildPlayerVitalsEvent(player, nowMs),
      );
    }
  }
  for (const player of expired) {
    removeAndFlush(player);
  }
}
