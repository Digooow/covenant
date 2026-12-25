import { Injectable } from '@nestjs/common';
import {
  type CraftCharacterRequest,
  type CraftDone,
  type CraftPendingState,
  type CraftStartRequest,
  type CraftStarted,
  type RecipeDef,
  cascadeSkillXp,
  craftQueueDurationMs,
  craftSkillXp,
  formatUnknownError,
  getRecipe,
  isWithinStationReach,
  lifeskillActionSeconds,
  planRecipeConsumption,
  rollCraftOutputs,
} from '@covenant/shared';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { WorldSyncService } from '../world/world-sync.service';
import { CraftPendingStore } from './crafting-pending.store';
import { CraftingRepository } from './crafting.repository';
import {
  type CraftResult,
  craftFailure,
  craftOk,
  grantCraftedOutputs,
  secureRandom,
} from './crafting-outcome.util';

/** As estações públicas da praça ainda não dão bônus (criacao-e-receitas.md §3). */
const PLAZA_STATION_BONUS = 0;

export interface CraftActor {
  readonly connectionId: string;
  readonly accountId: string;
}

/**
 * Criação em duas fases e sem estado no processo: `start` confere receita,
 * alcance e materiais e guarda a fila no Redis; `collect` confere de novo,
 * sorteia a qualidade e grava mochila e XP numa transação só.
 */
@Injectable()
export class CraftingService {
  constructor(
    private readonly worldSync: WorldSyncService,
    private readonly repository: CraftingRepository,
    private readonly pending: CraftPendingStore,
    private readonly logger: StructuredLoggerService,
  ) {}

  async start(
    actor: CraftActor,
    request: CraftStartRequest,
    nowMs: number,
  ): Promise<CraftResult<CraftStarted>> {
    const recipe = getRecipe(request.recipeId);
    if (!recipe) return craftFailure('unknown_recipe');
    const reach = this.checkReach(actor.connectionId, recipe);
    if (reach) return craftFailure(reach);
    const context = await this.repository.loadCraftContext(
      request.characterId,
      actor.accountId,
      recipe.skillId,
    );
    if (!context) return craftFailure('character_not_found');
    const plan = planRecipeConsumption(context.entries, recipe, request.times);
    if (plan.status !== 'ok') return craftFailure('missing_materials');
    const seconds = lifeskillActionSeconds(
      recipe.baseSeconds,
      context.skillRank,
      recipe.recommendedRank,
    );
    const state: CraftPendingState = {
      characterId: request.characterId,
      recipeId: recipe.id,
      times: request.times,
      startedAtMs: nowMs,
      endsAtMs: nowMs + craftQueueDurationMs(seconds, request.times),
    };
    const stored = await this.pending.start(actor.accountId, state, nowMs);
    if (!stored) return craftFailure('busy');
    return craftOk({
      recipeId: state.recipeId,
      times: state.times,
      startedAtMs: state.startedAtMs,
      endsAtMs: state.endsAtMs,
    });
  }

  async collect(
    actor: CraftActor,
    request: CraftCharacterRequest,
    nowMs: number,
  ): Promise<CraftResult<CraftDone>> {
    const claimed = await this.pending.claimReady(
      actor.accountId,
      request.characterId,
      nowMs,
    );
    if (claimed.status === 'missing') return craftFailure('nothing_pending');
    if (claimed.status === 'not_ready') return craftFailure('not_ready');
    const state = claimed.state;
    let result: FinishOutcome;
    try {
      result = await this.finishCraft(actor, state);
    } catch (error) {
      await this.restoreSafely(actor.accountId, state, nowMs);
      throw error;
    }
    if (result.kind === 'error' && result.retryable) {
      await this.restoreSafely(actor.accountId, state, nowMs);
    }
    return result.kind === 'ok' ? craftOk(result.value) : result.failure;
  }

  cancel(actor: CraftActor, request: CraftCharacterRequest): Promise<boolean> {
    return this.pending.cancel(actor.accountId, request.characterId);
  }

  private async restoreSafely(
    accountId: string,
    state: CraftPendingState,
    nowMs: number,
  ): Promise<void> {
    try {
      await this.pending.restore(accountId, state, nowMs);
    } catch (error) {
      this.logger.emitEvent(
        'error',
        `Falha ao devolver fila de criação para ${state.characterId}: ${formatUnknownError(error)}`,
        {
          context: CraftingService.name,
          errorCode: 'CRAFT_PENDING_RESTORE_FAILED',
        },
      );
    }
  }

  private async finishCraft(
    actor: CraftActor,
    state: CraftPendingState,
  ): Promise<FinishOutcome> {
    const recipe = getRecipe(state.recipeId);
    if (!recipe) return drop('unknown_recipe');
    const reach = this.checkReach(actor.connectionId, recipe);
    if (reach) return retry(reach);
    const context = await this.repository.loadCraftContext(
      state.characterId,
      actor.accountId,
      recipe.skillId,
    );
    if (!context) return drop('character_not_found');
    const plan = planRecipeConsumption(context.entries, recipe, state.times);
    if (plan.status !== 'ok') return drop('missing_materials');
    const outputs = rollCraftOutputs({
      recipe,
      times: state.times,
      consumed: plan.consumed,
      skillRank: context.skillRank,
      stationBonus: PLAZA_STATION_BONUS,
      random: secureRandom,
    });
    const entries = grantCraftedOutputs(
      plan.remaining,
      outputs,
      state.characterId,
    );
    if (!entries) return retry('inventory_full');
    const xp = craftSkillXp(
      recipe,
      state.times,
      plan.primaryItemKey,
      context.skillRank,
    );
    const committed = await this.repository.commitCraft({
      characterId: state.characterId,
      expectedVersion: context.inventoryVersion,
      entries,
      skillShares: cascadeSkillXp(recipe.skillId, xp),
    });
    if (committed.status !== 'ok') return retry('conflict');
    return {
      kind: 'ok',
      value: {
        recipeId: recipe.id,
        outputs: [...outputs],
        skillGains: [...committed.skillGains],
        inventoryVersion: committed.inventoryVersion,
      },
    };
  }

  private checkReach(
    connectionId: string,
    recipe: RecipeDef,
  ): 'not_in_world' | 'too_far' | null {
    const where = this.worldSync.positionOf(connectionId);
    if (!where) return 'not_in_world';
    const point = { x: where.position.x, z: where.position.z };
    return isWithinStationReach(where.layout, recipe.station, point)
      ? null
      : 'too_far';
  }
}

type FinishOutcome =
  | { readonly kind: 'ok'; readonly value: CraftDone }
  | {
      readonly kind: 'error';
      readonly retryable: boolean;
      readonly failure: CraftResult<CraftDone>;
    };

function retry(code: Parameters<typeof craftFailure>[0]): FinishOutcome {
  return { kind: 'error', retryable: true, failure: craftFailure(code) };
}

function drop(code: Parameters<typeof craftFailure>[0]): FinishOutcome {
  return { kind: 'error', retryable: false, failure: craftFailure(code) };
}
