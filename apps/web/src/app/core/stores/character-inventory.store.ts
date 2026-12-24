import { Injectable, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import type { AsyncState, CharacterInventoryResponse } from '@covenant/shared';
import type { Subscription } from 'rxjs';
import { CharacterApiClient } from '../http/character-api.client';
import { extractApiErrorMessage } from '../http/api-error.util';
import { ActiveCharacterStore } from './active-character.store';
import { createAccountEpoch, resetOnAccountChange } from './account-scope.util';

const INVENTORY_LOAD_ERROR_CODE = 'INVENTORY_LOAD_FAILED';
const INVENTORY_LOAD_ERROR_FALLBACK = 'Não foi possível carregar a mochila.';

/**
 * Mochila salva no servidor do personagem ativo. Recarrega sozinha quando o
 * personagem muda e pode ser recarregada depois de uma criação. Sem resposta
 * do servidor, quem lê cai no kit da ficha (modo solo).
 */
@Injectable({ providedIn: 'root' })
export class CharacterInventoryStore implements OnDestroy {
  private readonly api = inject(CharacterApiClient);
  private readonly roster = inject(ActiveCharacterStore);
  private readonly epoch = createAccountEpoch();
  private loadSub: Subscription | null = null;
  private loadedFor: string | null = null;

  private readonly stateSignal = signal<AsyncState<CharacterInventoryResponse>>({
    status: 'idle',
  });

  readonly state = this.stateSignal.asReadonly();

  /** Inventário do personagem ativo, ou `null` enquanto não houver um carregado. */
  readonly inventory = computed<CharacterInventoryResponse | null>(() => {
    const state = this.stateSignal();
    const activeId = this.roster.activeCharacter()?.id ?? null;
    if (state.status !== 'success' || state.data.characterId !== activeId) return null;
    return state.data;
  });

  constructor() {
    resetOnAccountChange(() => this.reset());
    effect(() => {
      const activeId = this.roster.activeCharacter()?.id ?? null;
      untracked(() => this.followActiveCharacter(activeId));
    });
  }

  ngOnDestroy(): void {
    this.loadSub?.unsubscribe();
    this.loadSub = null;
  }

  /** Lê de novo a mochila do personagem ativo (por exemplo, depois de criar um item). */
  reload(): void {
    const activeId = this.roster.activeCharacter()?.id ?? null;
    if (activeId) this.load(activeId);
  }

  private followActiveCharacter(activeId: string | null): void {
    if (activeId === this.loadedFor) return;
    if (!activeId) {
      this.reset();
      return;
    }
    this.load(activeId);
  }

  private load(characterId: string): void {
    this.loadSub?.unsubscribe();
    this.loadedFor = characterId;
    this.stateSignal.set({ status: 'loading' });
    const epoch = this.epoch.current();
    this.loadSub = this.api.getInventory(characterId).subscribe({
      next: (inventory) => {
        if (!this.epoch.isCurrent(epoch)) return;
        this.stateSignal.set({ status: 'success', data: inventory });
      },
      error: (err: unknown) => {
        if (!this.epoch.isCurrent(epoch)) return;
        this.stateSignal.set({
          status: 'error',
          error: {
            code: INVENTORY_LOAD_ERROR_CODE,
            message: extractApiErrorMessage(err, INVENTORY_LOAD_ERROR_FALLBACK),
            retryable: true,
          },
        });
      },
    });
  }

  private reset(): void {
    this.epoch.bump();
    this.loadSub?.unsubscribe();
    this.loadSub = null;
    this.loadedFor = null;
    this.stateSignal.set({ status: 'idle' });
  }
}
