import { Injectable } from '@nestjs/common';
import {
  type CombatMatchState,
  CombatMatchStateSchema,
} from '@covenant/shared';
import { RedisService } from '../../infra/redis.service';
import { REPLACE_COMBAT_MATCH_IF_UNCHANGED_LUA_SCRIPT } from './combat-match.lua';

/** Uma batalha ativa por conta; some sozinha 30 min depois do último turno. */
export const COMBAT_MATCH_TTL_SECONDS = 30 * 60;

const REPLACED_RESULT = 1;

export function combatMatchKey(accountId: string): string {
  return `combat:match:${accountId}`;
}

/**
 * Batalha lida mais a revisão opaca (o JSON exato guardado no Redis), usada
 * para gravar o próximo turno só se ninguém tiver mexido nela no meio tempo.
 */
export interface CombatMatchSnapshot {
  readonly state: CombatMatchState;
  readonly revision: string;
}

@Injectable()
export class CombatMatchStore {
  constructor(private readonly redis: RedisService) {}

  async loadSnapshot(accountId: string): Promise<CombatMatchSnapshot | null> {
    const raw = await this.redis.getString(combatMatchKey(accountId));
    if (!raw) return null;
    const parsed = CombatMatchStateSchema.safeParse(this.parseJson(raw));
    return parsed.success ? { state: parsed.data, revision: raw } : null;
  }

  save(accountId: string, state: CombatMatchState): Promise<void> {
    return this.redis.setStringEx(
      combatMatchKey(accountId),
      COMBAT_MATCH_TTL_SECONDS,
      JSON.stringify(state),
    );
  }

  /** Grava `next` só se a batalha guardada ainda for a da `revision` lida. */
  async replaceIfUnchanged(
    accountId: string,
    revision: string,
    next: CombatMatchState,
  ): Promise<boolean> {
    const result = await this.redis.evalScript(
      'combat_match_cas',
      REPLACE_COMBAT_MATCH_IF_UNCHANGED_LUA_SCRIPT,
      [combatMatchKey(accountId)],
      [revision, JSON.stringify(next), String(COMBAT_MATCH_TTL_SECONDS)],
    );
    return Number(result) === REPLACED_RESULT;
  }

  private parseJson(raw: string): unknown {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
}
