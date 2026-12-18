import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import {
  type CombatAction,
  type CombatMatchState,
  type CombatPosition,
  combatAttackableTargetIds,
  combatHero,
  combatReachableCells,
} from '@covenant/shared';
import type { Observable, Subscription } from 'rxjs';
import { extractApiErrorMessage } from '../../../core/http/api-error.util';
import { resetOnAccountChange } from '../../../core/stores/account-scope.util';
import { CombatApiClient } from './combat-api.client';

export type CombatArenaPhase = 'idle' | 'loading' | 'ready' | 'submitting' | 'error';

function cellKey(cell: CombatPosition): string {
  return `${cell.col}:${cell.row}`;
}

/**
 * Estado da tela `/combate/arena`. A tela só desenha e envia intenções; o
 * servidor devolve o turno já resolvido. As casas e alvos válidos usam as
 * mesmas regras de `@covenant/shared` apenas para destacar opções.
 */
@Injectable({ providedIn: 'root' })
export class CombatArenaStore {
  private readonly api = inject(CombatApiClient);
  private request: Subscription | null = null;

  private readonly matchSignal = signal<CombatMatchState | null>(null);
  private readonly phaseSignal = signal<CombatArenaPhase>('idle');
  private readonly errorSignal = signal<string | null>(null);

  readonly match = this.matchSignal.asReadonly();
  readonly phase = this.phaseSignal.asReadonly();
  readonly error = this.errorSignal.asReadonly();
  readonly busy = computed(() => {
    const phase = this.phaseSignal();
    return phase === 'loading' || phase === 'submitting';
  });
  readonly hero = computed(() => {
    const match = this.matchSignal();
    return match ? combatHero(match) : null;
  });
  readonly foes = computed(
    () => this.matchSignal()?.units.filter((unit) => unit.side === 'foe') ?? [],
  );
  readonly reachable = computed(() => {
    const match = this.matchSignal();
    return new Set(match ? combatReachableCells(match).map((cell) => cellKey(cell)) : []);
  });
  readonly targets = computed(() => {
    const match = this.matchSignal();
    return new Set(match ? combatAttackableTargetIds(match) : []);
  });
  readonly finished = computed(() => {
    const status = this.matchSignal()?.status;
    return status === 'victory' || status === 'defeat';
  });

  constructor() {
    resetOnAccountChange(() => this.reset());
  }

  /** Retoma a batalha da conta ou começa uma nova se não houver nenhuma. */
  resume(): void {
    this.run(this.api.currentMatch(), 'loading', (err) => {
      if (!(err instanceof HttpErrorResponse) || err.status !== 404) return false;
      this.startMatch();
      return true;
    });
  }

  startMatch(): void {
    this.run(this.api.startMatch(), 'loading');
  }

  moveTo(cell: CombatPosition): void {
    if (this.reachable().has(cellKey(cell))) {
      this.act({ type: 'move', to: cell });
    }
  }

  attack(targetId: string): void {
    if (this.targets().has(targetId)) {
      this.act({ type: 'attack', targetId });
    }
  }

  guard(): void {
    if (this.matchSignal()?.status === 'active') {
      this.act({ type: 'guard' });
    }
  }

  isReachable(cell: CombatPosition): boolean {
    return this.reachable().has(cellKey(cell));
  }

  private act(action: CombatAction): void {
    if (!this.busy()) {
      this.run(this.api.submitAction(action), 'submitting');
    }
  }

  private run(
    source: Observable<CombatMatchState>,
    phase: CombatArenaPhase,
    recover: (err: unknown) => boolean = () => false,
  ): void {
    this.request?.unsubscribe();
    this.phaseSignal.set(phase);
    this.errorSignal.set(null);
    this.request = source.subscribe({
      next: (match) => {
        this.matchSignal.set(match);
        this.phaseSignal.set('ready');
      },
      error: (err: unknown) => {
        if (recover(err)) return;
        this.phaseSignal.set('error');
        this.errorSignal.set(extractApiErrorMessage(err, 'A arena não respondeu. Tente de novo.'));
      },
    });
  }

  private reset(): void {
    this.request?.unsubscribe();
    this.request = null;
    this.matchSignal.set(null);
    this.phaseSignal.set('idle');
    this.errorSignal.set(null);
  }
}
