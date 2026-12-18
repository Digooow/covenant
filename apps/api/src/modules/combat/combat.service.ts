import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  type CombatAction,
  type CombatMatchState,
  CombatRuleError,
  createCombatMatch,
  resolveCombatTurn,
} from '@covenant/shared';
import { CombatMatchStore } from './combat-match.store';

/**
 * Combate tático autoritativo (`MEL-21`): o cliente só envia a intenção do
 * herói; dano, alcance e a resposta dos inimigos são calculados aqui com as
 * regras puras de `@covenant/shared`.
 */
@Injectable()
export class CombatService {
  constructor(private readonly matches: CombatMatchStore) {}

  async startMatch(accountId: string): Promise<CombatMatchState> {
    const state = createCombatMatch(randomUUID());
    await this.matches.save(accountId, state);
    return state;
  }

  async getCurrentMatch(accountId: string): Promise<CombatMatchState> {
    const state = await this.matches.load(accountId);
    if (!state) {
      throw new NotFoundException(
        'Nenhuma batalha em andamento. Comece uma nova.',
      );
    }
    return state;
  }

  async submitAction(
    accountId: string,
    action: CombatAction,
  ): Promise<CombatMatchState> {
    const current = await this.getCurrentMatch(accountId);
    const next = this.resolve(current, action);
    await this.matches.save(accountId, next);
    return next;
  }

  private resolve(
    state: CombatMatchState,
    action: CombatAction,
  ): CombatMatchState {
    try {
      return resolveCombatTurn(state, action);
    } catch (error) {
      if (!(error instanceof CombatRuleError)) throw error;
      if (error.code === 'MATCH_FINISHED') {
        throw new ConflictException(error.message);
      }
      throw new UnprocessableEntityException(error.message);
    }
  }
}
