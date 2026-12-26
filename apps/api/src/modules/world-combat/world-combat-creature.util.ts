import {
  COMBAT_REALTIME,
  type CombatCreatureStateEvent,
  type CombatVitalsEvent,
  WORLD_COMBAT_DEFAULT_SKILL_ID,
  type WorldMapLayout,
  type WorldVector3,
  combatRegionCoords,
  combatRegionKey,
  getWorldMapLayout,
  isDodgeInvulnerable,
  isInsidePlaza,
  sampleTerrainHeight,
  wrapPosition,
  wrappedPlanarDelta,
} from '@covenant/shared';
import type {
  CombatCreatureRuntime,
  CombatPlayerRuntime,
  RegisterCombatPlayerInput,
} from './world-combat.types';

export function createCombatPlayerRuntime(
  input: RegisterCombatPlayerInput,
): CombatPlayerRuntime {
  const layout = getWorldMapLayout(input.mapId);
  const coords = combatRegionCoords(layout, input.position);
  return {
    accountId: input.accountId,
    socketId: input.socketId,
    characterId: input.characterId,
    mapId: input.mapId,
    regionKey: combatRegionKey(coords.regionX, coords.regionZ),
    position: { ...input.position },
    yawRad: input.yawRad ?? 0,
    freeFlight: input.freeFlight ?? false,
    attributes: input.attributes,
    weaponPower: input.weaponPower ?? COMBAT_REALTIME.STARTER_WEAPON_POWER,
    armorDefense: input.armorDefense ?? 0,
    skills: new Map(
      (input.skills ?? []).map((entry) => [entry.skillId, { ...entry }]),
    ),
    hpCurrent: Math.max(0, Math.min(input.hpMax, input.hpCurrent)),
    hpMax: input.hpMax,
    staminaCurrent: Math.max(
      0,
      Math.min(input.staminaMax, input.staminaCurrent),
    ),
    staminaMax: input.staminaMax,
    state: 'free',
    guarding: false,
    lastCombatAtMs: 0,
    lastAttackAtMs: 0,
    dodgeStartedAtMs: null,
    lastStaminaSpendMs: 0,
    downedUntilMs: null,
    disconnectedAtMs: null,
    dirtyVitals: false,
    lastSkillId: WORLD_COMBAT_DEFAULT_SKILL_ID,
  };
}

const LEASH_REGEN_PER_SEC = 10;
const ARRIVE_EPS_M = 0.25;

export function buildCreatureStateEvent(
  creature: CombatCreatureRuntime,
  nowMs: number,
): CombatCreatureStateEvent {
  return {
    creatureId: creature.creatureId,
    archetypeId: creature.spec.id,
    regionKey: creature.regionKey,
    mapId: creature.mapId,
    status: creature.status,
    hp: Math.max(0, Math.round(creature.hp)),
    maxHp: creature.spec.maxHp,
    position: { ...creature.position },
    yawRad: creature.yawRad,
    serverTimeMs: nowMs,
  };
}

export function buildPlayerVitalsEvent(
  player: CombatPlayerRuntime,
  nowMs: number,
): CombatVitalsEvent {
  return {
    hpCurrent: Math.max(0, Math.round(player.hpCurrent)),
    hpMax: player.hpMax,
    staminaCurrent: Math.max(
      0,
      Math.min(player.staminaMax, Math.round(player.staminaCurrent * 10) / 10),
    ),
    staminaMax: player.staminaMax,
    state: player.state,
    guarding: player.guarding,
    dodgeActive: isDodgeInvulnerable(player.dodgeStartedAtMs, nowMs),
    serverTimeMs: nowMs,
  };
}

export function advancePlayerStamina(
  player: CombatPlayerRuntime,
  dtSec: number,
  nowMs: number,
): boolean {
  if (player.state === 'downed' || dtSec <= 0) return false;
  const beforeStamina = player.staminaCurrent;
  const beforeGuarding = player.guarding;

  if (player.guarding) {
    const next = Math.max(
      0,
      player.staminaCurrent -
        COMBAT_REALTIME.GUARD_STAMINA_DRAIN_PER_SEC * dtSec,
    );
    player.staminaCurrent = next;
    player.lastStaminaSpendMs = nowMs;
    if (next <= 0) {
      player.guarding = false;
    }
    return (
      player.staminaCurrent !== beforeStamina ||
      player.guarding !== beforeGuarding
    );
  }

  if (
    nowMs - player.lastStaminaSpendMs <
    COMBAT_REALTIME.STAMINA_REGEN_DELAY_MS
  ) {
    return false;
  }
  player.staminaCurrent = Math.min(
    player.staminaMax,
    player.staminaCurrent + COMBAT_REALTIME.STAMINA_REGEN_PER_SEC * dtSec,
  );
  return player.staminaCurrent !== beforeStamina;
}

export function isPlayerTargetable(
  layout: WorldMapLayout,
  player: CombatPlayerRuntime,
): boolean {
  if (player.state === 'downed' || player.freeFlight) return false;
  return !isInsidePlaza(layout, player.position);
}

export function findNearestTarget(
  layout: WorldMapLayout,
  creature: CombatCreatureRuntime,
  players: Iterable<CombatPlayerRuntime>,
): CombatPlayerRuntime | null {
  let closest: CombatPlayerRuntime | null = null;
  let closestDist: number = COMBAT_REALTIME.CREATURE_AGGRO_M;
  for (const player of players) {
    if (
      player.mapId !== creature.mapId ||
      !isPlayerTargetable(layout, player)
    ) {
      continue;
    }
    const delta = wrappedPlanarDelta(
      layout,
      creature.position,
      player.position,
    );
    const dist = Math.hypot(delta.x, delta.z);
    if (dist <= closestDist) {
      closest = player;
      closestDist = dist;
    }
  }
  return closest;
}

export function stepPositionTowards(
  layout: WorldMapLayout,
  from: WorldVector3,
  to: WorldVector3,
  maxStepM: number,
  blockPlaza: boolean,
): {
  readonly position: WorldVector3;
  readonly yawRad: number;
  readonly dist: number;
} {
  const delta = wrappedPlanarDelta(layout, from, to);
  const dist = Math.hypot(delta.x, delta.z);
  if (dist <= ARRIVE_EPS_M || maxStepM <= 0) {
    return { position: from, yawRad: Math.atan2(delta.x, delta.z), dist };
  }
  const step = Math.min(maxStepM, dist);
  const wrapped = wrapPosition(layout, {
    x: from.x + (delta.x / dist) * step,
    y: from.y,
    z: from.z + (delta.z / dist) * step,
  });
  if (blockPlaza && isInsidePlaza(layout, wrapped)) {
    return { position: from, yawRad: Math.atan2(delta.x, delta.z), dist };
  }
  return {
    position: {
      x: wrapped.x,
      y: sampleTerrainHeight(layout, wrapped.x, wrapped.z),
      z: wrapped.z,
    },
    yawRad: Math.atan2(delta.x, delta.z),
    dist,
  };
}

export function advanceLeashingCreature(
  layout: WorldMapLayout,
  creature: CombatCreatureRuntime,
  dtSec: number,
): void {
  const step = stepPositionTowards(
    layout,
    creature.position,
    creature.homePosition,
    creature.spec.speedMps * dtSec,
    true,
  );
  creature.position = step.position;
  creature.yawRad = step.yawRad;
  creature.hp = Math.min(
    creature.spec.maxHp,
    creature.hp + LEASH_REGEN_PER_SEC * dtSec,
  );
  if (step.dist <= ARRIVE_EPS_M) {
    creature.status = 'idle';
    creature.hp = creature.spec.maxHp;
    creature.targetAccountId = null;
    creature.contributors.clear();
  }
}

export function resetCreatureTelegraph(creature: CombatCreatureRuntime): void {
  creature.telegraphStartedAtMs = null;
  creature.telegraphLandsAtMs = null;
  creature.telegraphTargetAccountId = null;
  creature.telegraphTargetPosition = null;
}
