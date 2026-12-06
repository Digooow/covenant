import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { PrivacyConsentStore } from './privacy-consent.store';

export const SYSTEMS_SIDEBAR_PINNED_STORAGE_KEY = 'covenant_systems_sidebar_pinned';

/** Preferências de layout do HUD de gameplay (ex.: barra lateral de sistemas fixada). */
@Injectable({ providedIn: 'root' })
export class HudLayoutStore {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly privacy = inject(PrivacyConsentStore);
  private readonly sidebarPinnedSignal = signal(false);
  private readonly settingsOpenSequenceSignal = signal(0);

  readonly systemsSidebarPinned = this.sidebarPinnedSignal.asReadonly();
  readonly settingsOpenSequence = this.settingsOpenSequenceSignal.asReadonly();

  constructor() {
    this.privacy.registerNonEssentialStorageKey(SYSTEMS_SIDEBAR_PINNED_STORAGE_KEY);
    this.sidebarPinnedSignal.set(this.readPinned());
  }

  toggleSystemsSidebarPinned(): void {
    const next = !this.sidebarPinnedSignal();
    this.sidebarPinnedSignal.set(next);
    this.persistPinned(next);
  }

  requestSettingsMenu(): void {
    this.settingsOpenSequenceSignal.update((seq) => seq + 1);
  }

  private readPinned(): boolean {
    if (!this.isBrowser || !this.privacy.canPersistFunctionalPreferences()) {
      return false;
    }
    try {
      return globalThis.localStorage.getItem(SYSTEMS_SIDEBAR_PINNED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }

  private persistPinned(value: boolean): void {
    if (!this.isBrowser || !this.privacy.canPersistFunctionalPreferences()) {
      return;
    }
    try {
      globalThis.localStorage.setItem(SYSTEMS_SIDEBAR_PINNED_STORAGE_KEY, String(value));
    } catch {
      return;
    }
  }
}
