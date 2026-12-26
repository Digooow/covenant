import { Injectable } from '@nestjs/common';
import {
  type BuildMoveIntent,
  type BuildPlaceIntent,
  type BuildPlacementState,
  type BuildRemoveIntent,
  WORLD_BLUEPRINT_CATALOG,
  type WorldVector3,
  canDemolishPlacement,
} from '@covenant/shared';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { WorldSyncService } from '../world/world-sync.service';
import {
  type BuildingActionResult,
  type BuildingActor,
  commitPlacementWithRollback,
  coveredCostInventory,
  evaluatePlacementRules,
  failBuild,
  mapPlacementStoreError,
  resolveBuildTarget,
} from './world-building.helpers';
import { WorldBuildingRepository } from './world-building.repository';
import { WorldPlacementStore } from './world-placement.store';

export {
  type BuildingActionResult,
  type BuildingActor,
  buildErrorEvent,
} from './world-building.helpers';

/**
 * Serviço autoritativo de construção, plantio e povoados (`MEL-35`).
 * Em modo jogador, valida tudo no servidor e faz rollback no Redis caso a
 * dedução otimista de materiais no PostgreSQL falhe ou entre em conflito.
 */
@Injectable()
export class WorldBuildingService {
  constructor(
    private readonly worldSync: WorldSyncService,
    private readonly store: WorldPlacementStore,
    private readonly repository: WorldBuildingRepository,
    private readonly logger: StructuredLoggerService,
  ) {}

  async place(
    actor: BuildingActor,
    intent: BuildPlaceIntent,
    nowMs: number,
  ): Promise<BuildingActionResult> {
    const extra = { blueprintId: intent.blueprintId };
    if (intent.mode === 'creator' && actor.role !== 'ADMIN') {
      return failBuild('unauthorized_creator_mode', nowMs, extra);
    }
    const where = this.worldSync.positionOf(actor.connectionId);
    if (where?.mapId !== intent.mapId) {
      return failBuild('out_of_bounds', nowMs, extra);
    }
    const blueprint = WORLD_BLUEPRINT_CATALOG[intent.blueprintId];
    const target = resolveBuildTarget(
      where.layout,
      intent.position,
      intent.snapMode,
      intent.mode,
    );
    const inv =
      intent.mode === 'player'
        ? await this.repository.loadInventoryContext(actor.accountId)
        : null;
    const decision = await evaluatePlacementRules({
      store: this.store,
      layout: where.layout,
      mapId: intent.mapId,
      actor,
      mode: intent.mode,
      blueprintId: intent.blueprintId,
      blueprint,
      target,
      playerPosition: where.position,
      inventory: inv?.totals ?? {},
    });
    if (!decision.allowed) return failBuild(decision.reason, nowMs, extra);
    return commitPlacementWithRollback({
      store: this.store,
      repository: this.repository,
      logger: this.logger,
      context: WorldBuildingService.name,
      actor,
      intent,
      blueprint,
      position: target.position,
      inv,
      nowMs,
    });
  }

  async move(
    actor: BuildingActor,
    intent: BuildMoveIntent,
    nowMs: number,
  ): Promise<BuildingActionResult> {
    const context = await this.prepareMoveContext(actor, intent, nowMs);
    if (context.kind === 'error') return context;
    const { where, existing, blueprint } = context;
    const target = resolveBuildTarget(
      where.layout,
      intent.position,
      intent.snapMode,
      intent.mode,
    );
    const decision = await evaluatePlacementRules({
      store: this.store,
      layout: where.layout,
      mapId: intent.mapId,
      actor,
      mode: intent.mode,
      blueprintId: existing.blueprintId,
      blueprint,
      target,
      playerPosition: where.position,
      inventory: coveredCostInventory(blueprint.materialCosts),
      ignoreStructureId: existing.placementId,
    });
    if (!decision.allowed) {
      return failBuild(decision.reason, nowMs, {
        placementId: existing.placementId,
        blueprintId: existing.blueprintId,
      });
    }
    return this.commitMove(actor, intent, existing, target.position, nowMs);
  }

  async remove(
    actor: BuildingActor,
    intent: BuildRemoveIntent,
    nowMs: number,
  ): Promise<BuildingActionResult> {
    const { placementId, mapId, mode } = intent;
    if (mode === 'creator' && actor.role !== 'ADMIN') {
      return failBuild('unauthorized_creator_mode', nowMs, { placementId });
    }
    const existing = await this.store.get(mapId, placementId);
    if (!existing) return failBuild('not_found', nowMs, { placementId });
    const decision = canDemolishPlacement({
      role: actor.role,
      actorAccountId: actor.accountId,
      ownerAccountId: existing.ownerAccountId,
      blueprintId: existing.blueprintId,
      placedAtMs: existing.placedAtMs,
      nowMs,
    });
    const extra = { placementId, blueprintId: existing.blueprintId };
    if (!decision.allowed) return failBuild(decision.reason, nowMs, extra);
    const mutated = await this.store.remove({
      mapId,
      placementId,
      actorAccountId: actor.accountId,
      isAdmin: actor.role === 'ADMIN',
      expectedUpdatedAtMs: existing.updatedAtMs,
    });
    if (mutated.status !== 'ok') {
      return failBuild(mapPlacementStoreError(mutated.status), nowMs, extra);
    }
    return {
      kind: 'ok',
      event: { action: 'removed', mapId, placementId, serverTimeMs: nowMs },
    };
  }

  private async prepareMoveContext(
    actor: BuildingActor,
    intent: BuildMoveIntent,
    nowMs: number,
  ) {
    const { mapId, placementId, mode } = intent;
    if (mode === 'creator' && actor.role !== 'ADMIN') {
      return failBuild('unauthorized_creator_mode', nowMs, { placementId });
    }
    const where = this.worldSync.positionOf(actor.connectionId);
    if (where?.mapId !== mapId) {
      return failBuild('out_of_bounds', nowMs, { placementId });
    }
    const existing = await this.store.get(mapId, placementId);
    if (!existing) return failBuild('not_found', nowMs, { placementId });
    const bypass = mode === 'creator' || actor.role === 'ADMIN';
    if (!bypass && existing.ownerAccountId !== actor.accountId) {
      return failBuild('not_owner', nowMs, { placementId });
    }
    const blueprint = WORLD_BLUEPRINT_CATALOG[existing.blueprintId];
    return { kind: 'ready' as const, where, existing, blueprint };
  }

  private async commitMove(
    actor: BuildingActor,
    intent: BuildMoveIntent,
    existing: BuildPlacementState,
    position: WorldVector3,
    nowMs: number,
  ): Promise<BuildingActionResult> {
    const nextState: BuildPlacementState = {
      ...existing,
      snapMode: intent.snapMode,
      position,
      yawRad: intent.yawRad,
      updatedAtMs: Math.max(nowMs, existing.updatedAtMs + 1),
    };
    const mutated = await this.store.move({
      mapId: intent.mapId,
      placementId: existing.placementId,
      actorAccountId: actor.accountId,
      isAdmin: actor.role === 'ADMIN',
      expectedUpdatedAtMs: existing.updatedAtMs,
      nextState,
    });
    if (mutated.status !== 'ok') {
      return failBuild(mapPlacementStoreError(mutated.status), nowMs, {
        placementId: existing.placementId,
        blueprintId: existing.blueprintId,
      });
    }
    return {
      kind: 'ok',
      event: {
        action: 'moved',
        mapId: intent.mapId,
        placementId: existing.placementId,
        placement: nextState,
        serverTimeMs: nowMs,
      },
    };
  }
}
