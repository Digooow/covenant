import { Injectable } from '@nestjs/common';
import {
  GATHER_RECOMMENDED_RANKS,
  type GatherCancelledEvent,
  type GatherDoneEvent,
  type GatherError,
  type GatherErrorCode,
  type GatherNodeDef,
  type GatherProgressEvent,
  type GatherStartIntent,
  INVENTORY_RULES,
  type InventoryEntry,
  type ResourceStateEvent,
  addItemToInventory,
  applySkillTrainingAction,
  createInitialTrainingState,
  formatUnknownError,
  gatherDurationSec,
  gatherNodeCoordsFromId,
  gatherNodesInChunk,
  gatherRespawnMs,
  isWithinGatherRange,
  xpRequiredForSkillRank,
} from '@covenant/shared';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { PrismaService } from '../../infra/prisma.service';
import { WorldSyncService } from '../world/world-sync.service';
import {
  GatheringNodeStore,
  buildGatherPlan,
  gatherError,
  validateGatherPlan,
} from './gathering-node.store';
import {
  type GatherCharacterContext,
  commitGatherOutcome,
  loadGatherCharacter,
} from './gathering.repository';

export { gatherError } from './gathering-node.store';

const MS = 1000;

export interface GatherActor {
  readonly connectionId: string;
  readonly accountId: string;
}
export type GatherResult<T> =
  | { readonly kind: 'ok'; readonly value: T }
  | { readonly kind: 'error'; readonly error: GatherError };
export interface GatherCompleteOutput {
  readonly done: GatherDoneEvent;
  readonly resourceState: ResourceStateEvent;
}

const ok = <T>(value: T): GatherResult<T> => ({ kind: 'ok', value });
const fail = <T>(code: GatherErrorCode): GatherResult<T> => ({
  kind: 'error',
  error: gatherError(code),
});

@Injectable()
export class GatheringService {
  constructor(
    private readonly worldSync: WorldSyncService,
    private readonly nodeStore: GatheringNodeStore,
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLoggerService,
  ) {}

  async start(
    actor: GatherActor,
    req: GatherStartIntent,
    nowMs: number,
  ): Promise<GatherResult<GatherProgressEvent>> {
    const base = await this.load(actor, req);
    if (base.kind === 'error') return base;
    const { node, ctx } = base.value;
    const rank = ctx.skills.find((s) => s.skillId === node.skillId)?.rank ?? 0;
    const lockMs = Math.round(
      gatherDurationSec(node.baseSec, rank, GATHER_RECOMMENDED_RANKS.lendario) *
        MS,
    );
    const claim = await this.nodeStore.claim({
      nodeId: node.nodeId,
      accountId: actor.accountId,
      characterId: req.characterId,
      nowMs,
      durationMs: lockMs,
    });
    if (claim.status !== 'claimed') return fail(claim.status);
    const plan = this.plan(node, ctx, claim.epoch);
    const err = validateGatherPlan(node, ctx.staminaCurrent, ctx.entries, plan);
    if (err) {
      await this.unlock(node.nodeId, actor.accountId, req.characterId);
      return fail(err);
    }
    const { rarity, durationMs, staminaCost } = plan;
    return ok({
      nodeId: node.nodeId,
      itemId: node.itemId,
      rarity,
      startedAtMs: nowMs,
      endsAtMs: nowMs + durationMs,
      durationMs,
      staminaCost,
    });
  }

  async complete(
    actor: GatherActor,
    req: GatherStartIntent,
    nowMs: number,
    epochOverride?: number,
  ): Promise<GatherResult<GatherCompleteOutput>> {
    const base = await this.load(actor, req);
    if (base.kind === 'error') {
      await this.unlock(req.nodeId, actor.accountId, req.characterId);
      return base;
    }
    const { node, ctx } = base.value;
    const epoch =
      epochOverride ?? (await this.nodeStore.getNodeState(node.nodeId)).epoch;
    const plan = this.plan(node, ctx, epoch);
    const err = validateGatherPlan(node, ctx.staminaCurrent, ctx.entries, plan);
    const added = addItemToInventory(
      ctx.entries,
      { itemKey: node.itemId, quantity: plan.quantity, quality: plan.quality },
      INVENTORY_RULES.BACKPACK_SLOTS,
    );
    if (err || added.status !== 'ok' || added.overflow > 0) {
      await this.unlock(node.nodeId, actor.accountId, req.characterId);
      return fail(err ?? 'inventory_full');
    }
    const training = this.train(ctx, node.skillId, plan.xpGain);
    const nextStamina = Math.max(0, ctx.staminaCurrent - plan.staminaCost);
    const ver = await this.commit(
      actor,
      req,
      ctx.inventoryVersion,
      nextStamina,
      added.entries,
      training,
    );
    if (ver === null) return fail('conflict');
    return this.finish({ actor, req, node, epoch, nowMs, plan, training, ver });
  }

  async cancel(
    actor: GatherActor,
    req: GatherStartIntent,
  ): Promise<GatherCancelledEvent> {
    const cancelled = await this.nodeStore.release({
      nodeId: req.nodeId,
      accountId: actor.accountId,
      characterId: req.characterId,
    });
    return { nodeId: req.nodeId, cancelled };
  }

  private async finish(input: {
    actor: GatherActor;
    req: GatherStartIntent;
    node: GatherNodeDef;
    epoch: number;
    nowMs: number;
    plan: ReturnType<typeof buildGatherPlan>;
    training: ReturnType<typeof applySkillTrainingAction>;
    ver: number;
  }): Promise<GatherResult<GatherCompleteOutput>> {
    const { actor, req, node, epoch, nowMs, plan, training, ver } = input;
    const respawnAtMs =
      nowMs +
      gatherRespawnMs(
        plan.rarity,
        this.nodeStore.rollUnit(node.nodeId, epoch, 'respawn'),
      );
    const done = await this.nodeStore.complete({
      nodeId: node.nodeId,
      accountId: actor.accountId,
      characterId: req.characterId,
      nowMs,
      respawnAtMs,
    });
    if (done.status === 'lock_lost') return fail('conflict');
    const { itemId, nodeId, regionKey } = node;
    const { quantity, quality, rarity } = plan;
    return ok({
      done: {
        nodeId,
        itemId,
        quantity,
        quality,
        rarity,
        respawnAtMs,
        skillGains: [...training.skillGains],
        inventoryVersion: ver,
      },
      resourceState: { nodeId, regionKey, available: false, respawnAtMs },
    });
  }

  private async load(
    actor: GatherActor,
    req: GatherStartIntent,
  ): Promise<
    GatherResult<{ node: GatherNodeDef; ctx: GatherCharacterContext }>
  > {
    const where = this.worldSync.positionOf(actor.connectionId);
    if (!where) return fail('not_in_world');
    const coords = gatherNodeCoordsFromId(req.nodeId);
    const node = coords
      ? gatherNodesInChunk(where.layout, coords.cx, coords.cz).find(
          (c) => c.nodeId === req.nodeId,
        )
      : undefined;
    if (!node) return fail('unknown_node');
    if (
      !isWithinGatherRange(
        where.layout,
        { x: where.position.x, z: where.position.z },
        node.position,
      )
    )
      return fail('too_far');
    const ctx = await loadGatherCharacter(
      this.prisma,
      actor.accountId,
      req.characterId,
    );
    if (!ctx) return fail('character_not_found');
    return ok({ node, ctx });
  }

  private async commit(
    actor: GatherActor,
    req: GatherStartIntent,
    expectedVersion: number,
    nextStamina: number,
    entries: readonly InventoryEntry[],
    training: ReturnType<typeof applySkillTrainingAction>,
  ): Promise<number | null> {
    try {
      const nextVer = await commitGatherOutcome(this.prisma, {
        characterId: req.characterId,
        expectedVersion,
        nextStamina,
        entries,
        training,
      });
      if (nextVer === null) {
        await this.unlock(req.nodeId, actor.accountId, req.characterId);
      }
      return nextVer;
    } catch (error) {
      await this.unlock(req.nodeId, actor.accountId, req.characterId);
      throw error;
    }
  }

  private plan(
    node: GatherNodeDef,
    ctx: GatherCharacterContext,
    epoch: number,
  ) {
    const skillRank =
      ctx.skills.find((s) => s.skillId === node.skillId)?.rank ?? 0;
    return buildGatherPlan({
      node,
      skillRank,
      entries: ctx.entries,
      epoch,
      rollUnit: (id, ep, salt) => this.nodeStore.rollUnit(id, ep, salt),
    });
  }

  private train(ctx: GatherCharacterContext, skillId: string, xpGain: number) {
    const base = createInitialTrainingState(ctx.attributes);
    const merged: Record<
      string,
      { readonly rank: number; readonly xp: number; readonly xpToNext: number }
    > = { ...base.skills };
    for (const r of ctx.skills)
      merged[r.skillId] = {
        rank: r.rank,
        xp: r.xp,
        xpToNext: xpRequiredForSkillRank(r.rank),
      };
    return applySkillTrainingAction(
      { ...base, skills: merged },
      skillId,
      xpGain,
    );
  }

  private async unlock(
    nodeId: string,
    accountId: string,
    characterId: string,
  ): Promise<void> {
    try {
      await this.nodeStore.release({ nodeId, accountId, characterId });
    } catch (error) {
      this.logger.emitEvent(
        'error',
        `Falha ao liberar lock de coleta ${nodeId}: ${formatUnknownError(error)}`,
        {
          context: GatheringService.name,
          errorCode: 'GATHER_LOCK_RELEASE_FAILED',
        },
      );
    }
  }
}
