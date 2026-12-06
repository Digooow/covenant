import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import {
  type ChibiAppearance,
  ChibiAppearanceSchema,
  resolveChibiAppearance,
} from '@covenant/shared';
import { ActiveCharacterStore } from './active-character.store';
import { PrivacyConsentStore } from './privacy-consent.store';

export const CHIBI_APPEARANCE_STORAGE_KEY = 'covenant_chibi_appearance';

/**
 * Aparência do chibi no Mundo: escolha local do jogador (persistida como preferência funcional)
 * com fallback para a aparência do personagem ativo.
 */
@Injectable({ providedIn: 'root' })
export class ChibiAppearanceStore {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly privacy = inject(PrivacyConsentStore);
  private readonly activeCharacter = inject(ActiveCharacterStore);
  private readonly chosenSignal = signal<ChibiAppearance | null>(null);

  readonly hasLocalChoice = computed(() => this.chosenSignal() !== null);
  readonly appearance = computed<ChibiAppearance>(
    () =>
      this.chosenSignal() ??
      resolveChibiAppearance(this.activeCharacter.activeCharacter()?.appearance),
  );

  constructor() {
    this.privacy.registerNonEssentialStorageKey(CHIBI_APPEARANCE_STORAGE_KEY);
    this.chosenSignal.set(this.readStored());
  }

  choose(key: keyof ChibiAppearance, value: string): boolean {
    const parsed = ChibiAppearanceSchema.safeParse({ ...this.appearance(), [key]: value });
    if (!parsed.success) return false;
    this.chosenSignal.set(parsed.data);
    this.persist(parsed.data);
    return true;
  }

  resetToCharacter(): void {
    this.chosenSignal.set(null);
    this.persist(null);
  }

  private readStored(): ChibiAppearance | null {
    if (!this.isBrowser || !this.privacy.canPersistFunctionalPreferences()) return null;
    try {
      const raw = globalThis.localStorage.getItem(CHIBI_APPEARANCE_STORAGE_KEY);
      if (!raw) return null;
      const parsed = ChibiAppearanceSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  private persist(value: ChibiAppearance | null): void {
    if (!this.isBrowser || !this.privacy.canPersistFunctionalPreferences()) return;
    try {
      if (value) {
        globalThis.localStorage.setItem(CHIBI_APPEARANCE_STORAGE_KEY, JSON.stringify(value));
        return;
      }
      globalThis.localStorage.removeItem(CHIBI_APPEARANCE_STORAGE_KEY);
    } catch {
      return;
    }
  }
}
