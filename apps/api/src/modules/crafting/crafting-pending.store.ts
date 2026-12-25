import { Injectable } from '@nestjs/common';
import * as z from 'zod';
import {
  type CraftPendingState,
  CraftPendingStateSchema,
} from '@covenant/shared';
import {
  CANCEL_CRAFT_LUA_SCRIPT,
  CLAIM_READY_CRAFT_LUA_SCRIPT,
} from '../../infra/redis-lua.scripts';
import { RedisService } from '../../infra/redis.service';

/** Tempo extra para buscar o que ficou pronto antes de a fila sumir sozinha. */
export const CRAFT_PENDING_GRACE_SECONDS = 10 * 60;

const MS_PER_SECOND = 1000;

const StoredCraftPendingSchema = z.strictObject({
  accountId: z.uuid(),
  state: CraftPendingStateSchema,
});

export type CraftClaimResult =
  | { readonly status: 'missing' }
  | { readonly status: 'not_ready' }
  | { readonly status: 'claimed'; readonly state: CraftPendingState };

export function craftPendingKey(characterId: string): string {
  return `craft:pending:${characterId}`;
}

function parseStoredPending(
  raw: unknown,
  accountId: string,
  characterId: string,
): CraftPendingState | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = StoredCraftPendingSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    if (
      parsed.data.accountId !== accountId ||
      parsed.data.state.characterId !== characterId
    ) {
      return null;
    }
    return parsed.data.state;
  } catch {
    return null;
  }
}

function ttlSecondsFor(state: CraftPendingState, nowMs: number): number {
  const remainingMs = Math.max(0, state.endsAtMs - nowMs);
  return Math.ceil(remainingMs / MS_PER_SECOND) + CRAFT_PENDING_GRACE_SECONDS;
}

/** Uma fila de criação por personagem, guardada no Redis (servidor stateless). */
@Injectable()
export class CraftPendingStore {
  constructor(private readonly redis: RedisService) {}

  /** Grava a fila só se o personagem não tiver outra em andamento. */
  start(
    accountId: string,
    state: CraftPendingState,
    nowMs: number,
  ): Promise<boolean> {
    const payload = JSON.stringify({ accountId, state });
    return this.redis.setStringNxEx(
      craftPendingKey(state.characterId),
      ttlSecondsFor(state, nowMs),
      payload,
    );
  }

  /**
   * Valida dono, personagem e prazo no Redis antes de consumir a fila:
   * cliques antecipados ou de outro personagem não criam janela de corrida.
   */
  async claimReady(
    accountId: string,
    characterId: string,
    nowMs: number,
  ): Promise<CraftClaimResult> {
    const raw = await this.redis.evalScript(
      'craft_claim_ready',
      CLAIM_READY_CRAFT_LUA_SCRIPT,
      [craftPendingKey(characterId)],
      [accountId, characterId, String(nowMs)],
    );
    if (!Array.isArray(raw)) return { status: 'missing' };
    const status: unknown = raw[0];
    if (status === 'not_ready') return { status: 'not_ready' };
    if (status !== 'claimed') return { status: 'missing' };
    const state = parseStoredPending(raw[1], accountId, characterId);
    return state ? { status: 'claimed', state } : { status: 'missing' };
  }

  /** Devolve a fila quando a busca não pôde terminar (longe, conflito ou erro transitório). */
  async restore(
    accountId: string,
    state: CraftPendingState,
    nowMs: number,
  ): Promise<void> {
    await this.start(accountId, state, nowMs);
  }

  /** Remove a fila somente se pertencer à conta autenticada. */
  async cancel(accountId: string, characterId: string): Promise<boolean> {
    const removed = await this.redis.evalScript(
      'craft_cancel',
      CANCEL_CRAFT_LUA_SCRIPT,
      [craftPendingKey(characterId)],
      [accountId],
    );
    return Number(removed) > 0;
  }
}
