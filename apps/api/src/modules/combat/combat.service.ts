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
import {
  type CombatMatchSnapshot,
  CombatMatchStore,
} from './combat-match.store';

export const COMBAT_TURN_CONFLICT_MESSAGE =
  'A batalha mudou enquanto sua ação era processada. Recarregue e tente de novo.';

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
    const snapshot = await this.requireSnapshot(accountId);
    return snapshot.state;
  }

  /**
   * Resolve o turno e grava com compare-and-set: se outra ação da mesma conta
   * gravou antes, esta recebe 409 em vez de sobrescrever o turno resolvido.
   */
  async submitAction(
    accountId: string,
    action: CombatAction,
  ): Promise<CombatMatchState> {
    const snapshot = await this.requireSnapshot(accountId);
    const next = this.resolve(snapshot.state, action);
    const saved = await this.matches.replaceIfUnchanged(
      accountId,
      snapshot.revision,
      next,
    );
    if (!saved) {
      throw new ConflictException(COMBAT_TURN_CONFLICT_MESSAGE);
    }
    return next;
  }

  private async requireSnapshot(
    accountId: string,
  ): Promise<CombatMatchSnapshot> {
    const snapshot = await this.matches.loadSnapshot(accountId);
    if (!snapshot) {
      throw new NotFoundException(
        'Nenhuma batalha em andamento. Comece uma nova.',
      );
    }
    return snapshot;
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
