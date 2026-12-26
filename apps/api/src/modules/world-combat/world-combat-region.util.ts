import {
  COMBAT_REALTIME,
  COMBAT_SOCKET_EVENTS,
  type WorldMapId,
  combatRegionKey,
  deterministicCampsForRegion,
  getWorldCreatureSpec,
  getWorldMapLayout,
  wrappedPlanarDelta,
} from '@covenant/shared';
import {
  advanceLeashingCreature,
  buildCreatureStateEvent,
  findNearestTarget,
  isPlayerTargetable,
  resetCreatureTelegraph,
  stepPositionTowards,
} from './world-combat-creature.util';
import type { PersistCombatPlayerFn } from './world-combat-player.util';
import { applyIncomingPlayerHit } from './world-combat-resolution.util';
import type {
  CombatCreatureRuntime,
  CombatEventEmitter,
  CombatPlayerRuntime,
  CombatRegionRuntime,
} from './world-combat.types';

export function createRegionRuntime(
  mapId: WorldMapId,
  regionX: number,
  regionZ: number,
  nowMs: number,
  populateCreatures: boolean,
): CombatRegionRuntime {
  const layout = getWorldMapLayout(mapId);
  const regionKey = combatRegionKey(regionX, regionZ);
  const creatures = new Map<string, CombatCreatureRuntime>();
  if (populateCreatures) {
    for (const camp of deterministicCampsForRegion(layout, regionX, regionZ)) {
      for (const spawn of camp.creatures) {
        const spec = getWorldCreatureSpec(spawn.archetypeId);
        creatures.set(spawn.creatureId, {
          creatureId: spawn.creatureId,
          spec,
          mapId,
          regionKey,
          homePosition: { ...spawn.homePosition },
          position: { ...spawn.homePosition },
          yawRad: 0,
          hp: spec.maxHp,
          status: 'idle',
          targetAccountId: null,
          lastAttackAtMs: 0,
          telegraphStartedAtMs: null,
          telegraphLandsAtMs: null,
          telegraphTargetAccountId: null,
          telegraphTargetPosition: null,
          respawnAtMs: null,
          contributors: new Map(),
        });
      }
    }
  }
  return { regionKey, mapId, layout, creatures, leaseRenewedAtMs: nowMs };
}

export interface StepCreatureContext {
  readonly region: CombatRegionRuntime;
  readonly players: ReadonlyMap<string, CombatPlayerRuntime>;
  readonly dtSec: number;
  readonly nowMs: number;
  readonly emitter: CombatEventEmitter | null;
  readonly persist: PersistCombatPlayerFn;
}

function emitCreatureState(
  emitter: CombatEventEmitter | null,
  creature: CombatCreatureRuntime,
  nowMs: number,
): void {
  emitter?.toRegion(
    creature.mapId,
    creature.regionKey,
    COMBAT_SOCKET_EVENTS.CREATURE_STATE,
    buildCreatureStateEvent(creature, nowMs),
  );
}

function resolveCreatureTarget(
  region: CombatRegionRuntime,
  creature: CombatCreatureRuntime,
  players: ReadonlyMap<string, CombatPlayerRuntime>,
): CombatPlayerRuntime | null {
  if (creature.targetAccountId) {
    const current = players.get(creature.targetAccountId);
    if (current && isPlayerTargetable(region.layout, current)) return current;
    creature.targetAccountId = null;
  }
  const next = findNearestTarget(region.layout, creature, players.values());
  creature.targetAccountId = next?.accountId ?? null;
  return next;
}

function startCreatureTelegraph(
  emitter: CombatEventEmitter | null,
  creature: CombatCreatureRuntime,
  target: CombatPlayerRuntime,
  nowMs: number,
): void {
  creature.status = 'telegraph';
  creature.telegraphStartedAtMs = nowMs;
  creature.telegraphLandsAtMs = nowMs + COMBAT_REALTIME.TELEGRAPH_MS;
  creature.telegraphTargetAccountId = target.accountId;
  creature.telegraphTargetPosition = { ...target.position };
  emitter?.toRegion(
    creature.mapId,
    creature.regionKey,
    COMBAT_SOCKET_EVENTS.TELEGRAPH,
    {
      creatureId: creature.creatureId,
      archetypeId: creature.spec.id,
      targetAccountId: target.accountId,
      regionKey: creature.regionKey,
      position: { ...creature.position },
      targetPosition: { ...target.position },
      radiusM: creature.spec.rangeM,
      startsAtMs: nowMs,
      landsAtMs: creature.telegraphLandsAtMs,
      durationMs: COMBAT_REALTIME.TELEGRAPH_MS,
      kind: creature.spec.role,
    },
  );
}

function stepTelegraphingCreature(
  ctx: StepCreatureContext,
  creature: CombatCreatureRuntime,
): void {
  if (
    creature.telegraphLandsAtMs === null ||
    ctx.nowMs < creature.telegraphLandsAtMs
  ) {
    return;
  }
  const target = creature.telegraphTargetAccountId
    ? ctx.players.get(creature.telegraphTargetAccountId)
    : undefined;
  resetCreatureTelegraph(creature);
  creature.lastAttackAtMs = ctx.nowMs;
  creature.status = 'chase';
  if (!target) return;
  applyIncomingPlayerHit({
    creature,
    target,
    layout: ctx.region.layout,
    nowMs: ctx.nowMs,
    emitter: ctx.emitter,
    persist: ctx.persist,
  });
}

function stepDeadCreature(
  ctx: StepCreatureContext,
  creature: CombatCreatureRuntime,
): void {
  if (creature.respawnAtMs === null || ctx.nowMs < creature.respawnAtMs) return;
  creature.hp = creature.spec.maxHp;
  creature.position = { ...creature.homePosition };
  creature.status = 'idle';
  creature.respawnAtMs = null;
  creature.contributors.clear();
  emitCreatureState(ctx.emitter, creature, ctx.nowMs);
}

export function stepCreatureTick(
  ctx: StepCreatureContext,
  creature: CombatCreatureRuntime,
): void {
  if (creature.status === 'dead') {
    stepDeadCreature(ctx, creature);
    return;
  }
  if (creature.status === 'leash') {
    advanceLeashingCreature(ctx.region.layout, creature, ctx.dtSec);
    emitCreatureState(ctx.emitter, creature, ctx.nowMs);
    return;
  }
  const homeDelta = wrappedPlanarDelta(
    ctx.region.layout,
    creature.homePosition,
    creature.position,
  );
  if (Math.hypot(homeDelta.x, homeDelta.z) > COMBAT_REALTIME.CREATURE_LEASH_M) {
    creature.status = 'leash';
    resetCreatureTelegraph(creature);
    return;
  }
  if (creature.status === 'telegraph') {
    stepTelegraphingCreature(ctx, creature);
    return;
  }
  const target = resolveCreatureTarget(ctx.region, creature, ctx.players);
  if (!target) {
    creature.status = 'idle';
    return;
  }
  const delta = wrappedPlanarDelta(
    ctx.region.layout,
    creature.position,
    target.position,
  );
  const dist = Math.hypot(delta.x, delta.z);
  if (
    dist <= creature.spec.rangeM &&
    ctx.nowMs - creature.lastAttackAtMs >= creature.spec.cooldownMs
  ) {
    startCreatureTelegraph(ctx.emitter, creature, target, ctx.nowMs);
    return;
  }
  creature.status = 'chase';
  if (dist <= creature.spec.preferredDistM) return;
  const step = stepPositionTowards(
    ctx.region.layout,
    creature.position,
    target.position,
    creature.spec.speedMps * ctx.dtSec,
    true,
  );
  creature.position = step.position;
  creature.yawRad = step.yawRad;
  emitCreatureState(ctx.emitter, creature, ctx.nowMs);
}

export function findCreatureInRegions(
  regions: Iterable<CombatRegionRuntime>,
  mapId: WorldMapId,
  creatureId: string,
): {
  readonly region: CombatRegionRuntime;
  readonly creature: CombatCreatureRuntime;
} | null {
  for (const region of regions) {
    if (region.mapId !== mapId) continue;
    const creature = region.creatures.get(creatureId);
    if (creature) return { region, creature };
  }
  return null;
}
