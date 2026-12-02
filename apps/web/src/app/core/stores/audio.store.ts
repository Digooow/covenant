import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { PrivacyConsentStore } from './privacy-consent.store';

export const AUDIO_MUTED_STORAGE_KEY = 'covenant_audio_muted';
export const AUDIO_SFX_STORAGE_KEY = 'covenant_audio_sfx';
export const AUDIO_MUSIC_STORAGE_KEY = 'covenant_audio_music';
export const AUDIO_MUSIC_VOLUME_STORAGE_KEY = 'covenant_audio_music_volume';

export const DEFAULT_MUSIC_VOLUME = 0.45;

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_MUSIC_VOLUME;
  }
  return Math.min(1, Math.max(0, Math.round(value * 100) / 100));
}

@Injectable({ providedIn: 'root' })
export class AudioStore {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly privacy = inject(PrivacyConsentStore);

  private readonly mutedSignal = signal(false);
  private readonly sfxEnabledSignal = signal(true);
  private readonly musicEnabledSignal = signal(true);
  private readonly musicVolumeSignal = signal(DEFAULT_MUSIC_VOLUME);

  readonly muted = this.mutedSignal.asReadonly();
  readonly sfxEnabled = this.sfxEnabledSignal.asReadonly();
  readonly musicEnabled = this.musicEnabledSignal.asReadonly();
  readonly musicVolume = this.musicVolumeSignal.asReadonly();

  constructor() {
    this.privacy.registerNonEssentialStorageKey(
      AUDIO_MUTED_STORAGE_KEY,
      AUDIO_SFX_STORAGE_KEY,
      AUDIO_MUSIC_STORAGE_KEY,
      AUDIO_MUSIC_VOLUME_STORAGE_KEY,
    );
    this.mutedSignal.set(this.readBooleanFlag(AUDIO_MUTED_STORAGE_KEY, false));
    this.sfxEnabledSignal.set(this.readBooleanFlag(AUDIO_SFX_STORAGE_KEY, true));
    this.musicEnabledSignal.set(this.readBooleanFlag(AUDIO_MUSIC_STORAGE_KEY, true));
    this.musicVolumeSignal.set(
      this.readNumericValue(AUDIO_MUSIC_VOLUME_STORAGE_KEY, DEFAULT_MUSIC_VOLUME),
    );
  }

  toggleMute(): void {
    this.setMuted(!this.mutedSignal());
  }

  setMuted(value: boolean): void {
    this.mutedSignal.set(value);
    this.persistValue(AUDIO_MUTED_STORAGE_KEY, value ? 'true' : 'false');
  }

  toggleSfx(): void {
    this.setSfxEnabled(!this.sfxEnabledSignal());
  }

  setSfxEnabled(value: boolean): void {
    this.sfxEnabledSignal.set(value);
    this.persistValue(AUDIO_SFX_STORAGE_KEY, value ? 'true' : 'false');
  }

  toggleMusic(): void {
    this.setMusicEnabled(!this.musicEnabledSignal());
  }

  setMusicEnabled(value: boolean): void {
    this.musicEnabledSignal.set(value);
    this.persistValue(AUDIO_MUSIC_STORAGE_KEY, value ? 'true' : 'false');
  }

  setMusicVolume(volume: number): void {
    const normalized = clampVolume(volume);
    this.musicVolumeSignal.set(normalized);
    this.persistValue(AUDIO_MUSIC_VOLUME_STORAGE_KEY, String(normalized));
  }

  private readStorageItem(key: string): string | null {
    if (!this.isBrowser || !this.privacy.canPersistFunctionalPreferences()) {
      return null;
    }
    try {
      return globalThis.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private readBooleanFlag(key: string, fallback: boolean): boolean {
    const raw = this.readStorageItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return fallback;
  }

  private readNumericValue(key: string, fallback: number): number {
    const raw = this.readStorageItem(key);
    if (raw === null) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clampVolume(parsed) : fallback;
  }

  private persistValue(key: string, value: string): void {
    if (!this.isBrowser || !this.privacy.canPersistFunctionalPreferences()) {
      return;
    }
    try {
      globalThis.localStorage.setItem(key, value);
    } catch {
      return;
    }
  }
}
