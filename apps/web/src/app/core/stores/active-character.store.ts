import { isPlatformBrowser } from '@angular/common';
import {
  Injectable,
  OnDestroy,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import type { AsyncState, CharacterSheet } from '@covenant/shared';
import type { Subscription } from 'rxjs';
import { CharacterApiClient } from '../http/character-api.client';
import { extractApiErrorMessage } from '../http/api-error.util';
import { createAccountEpoch } from './account-scope.util';
import { AuthStore } from './auth.store';
import { PrivacyConsentStore } from './privacy-consent.store';

export const ACTIVE_CHARACTER_STORAGE_KEY = 'covenant_active_character';
const ROSTER_PAGE_LIMIT = 20;
const ROSTER_LOAD_ERROR_CODE = 'CHARACTER_LOAD_FAILED';
const ROSTER_LOAD_ERROR_FALLBACK = 'Não foi possível carregar seus personagens.';

/**
 * Personagens da conta e o personagem ativo (selecionado para jogar).
 * Compartilhado entre o seletor do HUD, o Estúdio de Personagem e o Mundo.
 */
@Injectable({ providedIn: 'root' })
export class ActiveCharacterStore implements OnDestroy {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly api = inject(CharacterApiClient);
  private readonly auth = inject(AuthStore);
  private readonly privacy = inject(PrivacyConsentStore);
  private readonly epoch = createAccountEpoch();
  private loadSub: Subscription | null = null;

  private readonly rosterSignal = signal<AsyncState<readonly CharacterSheet[]>>({
    status: 'idle',
  });
  private readonly selectedIdSignal = signal<string | null>(this.readStoredSelection());

  readonly rosterState = this.rosterSignal.asReadonly();
  readonly selectedId = this.selectedIdSignal.asReadonly();

  readonly characters = computed<readonly CharacterSheet[]>(() => {
    const state = this.rosterSignal();
    return state.status === 'success' ? state.data : [];
  });

  readonly loadErrorMessage = computed<string | null>(() => {
    const state = this.rosterSignal();
    return state.status === 'error' ? state.error.message : null;
  });

  readonly activeCharacter = computed<CharacterSheet | null>(() => {
    if (!this.auth.isAuthenticated()) {
      return null;
    }
    const list = this.characters();
    const selectedId = this.selectedIdSignal();
    return list.find((item) => item.id === selectedId) ?? list[0] ?? null;
  });

  constructor() {
    this.privacy.registerNonEssentialStorageKey(ACTIVE_CHARACTER_STORAGE_KEY);
    effect(() => {
      if (!this.auth.isAuthenticated()) {
        untracked(() => {
          this.epoch.bump();
          this.loadSub?.unsubscribe();
          this.loadSub = null;
          this.rosterSignal.set({ status: 'idle' });
        });
      }
    });
  }

  ngOnDestroy(): void {
    this.loadSub?.unsubscribe();
    this.loadSub = null;
  }

  /** Carrega a lista apenas se ainda não houver carga feita ou em andamento. */
  ensureLoaded(): void {
    if (this.auth.isAuthenticated() && this.rosterSignal().status === 'idle') {
      this.load();
    }
  }

  load(onLoaded?: (items: readonly CharacterSheet[]) => void): void {
    this.loadSub?.unsubscribe();
    this.loadSub = null;
    if (!this.auth.isAuthenticated()) {
      this.rosterSignal.set({ status: 'idle' });
      return;
    }
    this.rosterSignal.set({ status: 'loading' });
    const epoch = this.epoch.current();
    this.loadSub = this.api.listCharacters(ROSTER_PAGE_LIMIT, 0).subscribe({
      next: (res) => {
        if (!this.epoch.isCurrent(epoch)) return;
        this.rosterSignal.set({ status: 'success', data: res.items });
        this.reconcileSelection(res.items);
        onLoaded?.(res.items);
      },
      error: (err: unknown) => {
        if (!this.epoch.isCurrent(epoch)) return;
        this.rosterSignal.set({
          status: 'error',
          error: {
            code: ROSTER_LOAD_ERROR_CODE,
            message: extractApiErrorMessage(err, ROSTER_LOAD_ERROR_FALLBACK),
            retryable: true,
          },
        });
      },
    });
  }

  select(characterId: string): void {
    this.selectedIdSignal.set(characterId);
    this.persistSelection(characterId);
  }

  /** Insere um personagem novo no topo ou substitui a versão salva de um existente. */
  upsert(sheet: CharacterSheet): void {
    const current = this.characters();
    const exists = current.some((item) => item.id === sheet.id);
    const next = exists
      ? current.map((item) => (item.id === sheet.id ? sheet : item))
      : [sheet, ...current];
    this.rosterSignal.set({ status: 'success', data: next });
  }

  private reconcileSelection(items: readonly CharacterSheet[]): void {
    const selectedId = this.selectedIdSignal();
    if (selectedId && items.some((item) => item.id === selectedId)) {
      return;
    }
    const first = items[0];
    if (first) {
      this.select(first.id);
      return;
    }
    this.selectedIdSignal.set(null);
    this.clearStoredSelection();
  }

  private clearStoredSelection(): void {
    if (!this.isBrowser) return;
    try {
      globalThis.localStorage.removeItem(ACTIVE_CHARACTER_STORAGE_KEY);
    } catch {
      return;
    }
  }

  private readStoredSelection(): string | null {
    if (!this.isBrowser || !this.privacy.canPersistFunctionalPreferences()) {
      return null;
    }
    try {
      return globalThis.localStorage.getItem(ACTIVE_CHARACTER_STORAGE_KEY);
    } catch {
      return null;
    }
  }

  private persistSelection(characterId: string): void {
    if (!this.isBrowser || !this.privacy.canPersistFunctionalPreferences()) {
      return;
    }
    try {
      globalThis.localStorage.setItem(ACTIVE_CHARACTER_STORAGE_KEY, characterId);
    } catch {
      return;
    }
  }
}
