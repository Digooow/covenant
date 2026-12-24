import { Injectable } from '@nestjs/common';
import {
  type CraftPendingState,
  CraftPendingStateSchema,
} from '@covenant/shared';
import { RedisService } from '../../infra/redis.service';

/** Tempo extra para buscar o que ficou pronto antes de a fila sumir sozinha. */
export const CRAFT_PENDING_GRACE_SECONDS = 10 * 60;

const MS_PER_SECOND = 1000;

export function craftPendingKey(accountId: string): string {
  return `craft:pending:${accountId}`;
}

function parsePending(raw: string | null): CraftPendingState | null {
  if (!raw) return null;
  try {
    const parsed = CraftPendingStateSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function ttlSecondsFor(state: CraftPendingState, nowMs: number): number {
  const remainingMs = Math.max(0, state.endsAtMs - nowMs);
  return Math.ceil(remainingMs / MS_PER_SECOND) + CRAFT_PENDING_GRACE_SECONDS;
}

/** Uma fila de criação por conta, guardada no Redis (o servidor não guarda estado). */
@Injectable()
export class CraftPendingStore {
  constructor(private readonly redis: RedisService) {}

  /** Grava a fila só se a conta não tiver outra em andamento. */
  start(
    accountId: string,
    state: CraftPendingState,
    nowMs: number,
  ): Promise<boolean> {
    return this.redis.setStringNxEx(
      craftPendingKey(accountId),
      ttlSecondsFor(state, nowMs),
      JSON.stringify(state),
    );
  }

  /** Tira a fila do Redis de uma vez, para duas buscas ao mesmo tempo não criarem em dobro. */
  async claim(accountId: string): Promise<CraftPendingState | null> {
    return parsePending(
      await this.redis.consumeString(craftPendingKey(accountId)),
    );
  }

  /** Devolve a fila quando a busca não pôde terminar (longe, cedo demais, conflito). */
  async restore(
    accountId: string,
    state: CraftPendingState,
    nowMs: number,
  ): Promise<void> {
    await this.start(accountId, state, nowMs);
  }

  async cancel(accountId: string): Promise<boolean> {
    return (await this.redis.delKeys(craftPendingKey(accountId))) > 0;
  }
}
