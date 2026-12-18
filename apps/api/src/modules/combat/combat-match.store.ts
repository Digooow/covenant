import { Injectable } from '@nestjs/common';
import {
  type CombatMatchState,
  CombatMatchStateSchema,
} from '@covenant/shared';
import { RedisService } from '../../infra/redis.service';

/** Uma batalha ativa por conta; some sozinha 30 min depois do último turno. */
export const COMBAT_MATCH_TTL_SECONDS = 30 * 60;

export function combatMatchKey(accountId: string): string {
  return `combat:match:${accountId}`;
}

@Injectable()
export class CombatMatchStore {
  constructor(private readonly redis: RedisService) {}

  async load(accountId: string): Promise<CombatMatchState | null> {
    const raw = await this.redis.getString(combatMatchKey(accountId));
    if (!raw) return null;
    const parsed = CombatMatchStateSchema.safeParse(this.parseJson(raw));
    return parsed.success ? parsed.data : null;
  }

  save(accountId: string, state: CombatMatchState): Promise<void> {
    return this.redis.setStringEx(
      combatMatchKey(accountId),
      COMBAT_MATCH_TTL_SECONDS,
      JSON.stringify(state),
    );
  }

  private parseJson(raw: string): unknown {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
}
