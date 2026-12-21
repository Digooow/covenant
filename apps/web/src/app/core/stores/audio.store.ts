import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import {
  type BackgroundAudioMode,
  BackgroundAudioModeSchema,
  DEFAULT_BACKGROUND_MUSIC_MODE,
  DEFAULT_BACKGROUND_SFX_MODE,
  DEFAULT_MUSIC_END_BEHAVIOR,
  DEFAULT_PLAYER_MUSIC_PREFERENCES,
  MUSIC_SELECTION_ADAPTIVE,
  type MusicChillingFocus,
  type MusicEndBehavior,
  type MusicPlayerSource,
  type MusicPool,
  type MusicPoolPlayMode,
  type MusicSelection,
  type MusicTrackId,
  type PlayerMusicPreferences,
  type PoolTrackMutationResult,
  parseMusicEndBehavior,
  parseMusicSelection,
  parsePlayerMusicPreferences,
  setPoolPinnedTrack,
  setTrackAllowedInPool,
} from '@covenant/shared';
import { PrivacyConsentStore } from './privacy-consent.store';

const AUDIO_MUTED_STORAGE_KEY = 'covenant_audio_muted';
const AUDIO_SFX_STORAGE_KEY = 'covenant_audio_sfx';
const AUDIO_MUSIC_STORAGE_KEY = 'covenant_audio_music';
const AUDIO_MUSIC_VOLUME_STORAGE_KEY = 'covenant_audio_music_volume';
export const AUDIO_BACKGROUND_MUSIC_MODE_STORAGE_KEY = 'backgroundMusicMode';
export const AUDIO_BACKGROUND_SFX_MODE_STORAGE_KEY = 'backgroundSfxMode';
const AUDIO_MUSIC_SELECTION_STORAGE_KEY = 'covenant_audio_music_selection';
const AUDIO_MUSIC_END_BEHAVIOR_STORAGE_KEY = 'covenant_audio_music_end_behavior';
const AUDIO_PLAYER_PREFERENCES_STORAGE_KEY = 'covenant_audio_player_prefs';

const DEFAULT_MUSIC_VOLUME = 0.45;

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
  private readonly backgroundMusicModeSignal = signal<BackgroundAudioMode>(
    DEFAULT_BACKGROUND_MUSIC_MODE,
  );
  private readonly backgroundSfxModeSignal = signal<BackgroundAudioMode>(
    DEFAULT_BACKGROUND_SFX_MODE,
  );
  private readonly musicSelectionSignal = signal<MusicSelection>(MUSIC_SELECTION_ADAPTIVE);
  private readonly playerPreferencesSignal = signal<PlayerMusicPreferences>(
    DEFAULT_PLAYER_MUSIC_PREFERENCES,
  );

  readonly muted = this.mutedSignal.asReadonly();
  readonly sfxEnabled = this.sfxEnabledSignal.asReadonly();
  readonly musicEnabled = this.musicEnabledSignal.asReadonly();
  readonly musicVolume = this.musicVolumeSignal.asReadonly();
  readonly backgroundMusicMode = this.backgroundMusicModeSignal.asReadonly();
  readonly backgroundSfxMode = this.backgroundSfxModeSignal.asReadonly();
  /** `adaptive` segue o diretor musical; um id de faixa fixa a música escolhida pelo jogador. */
  readonly musicSelection = this.musicSelectionSignal.asReadonly();
  /** Derivado de `playerPreferences.chilling.playMode` (fonte única de verdade). */
  readonly musicEndBehavior = computed<MusicEndBehavior>(() =>
    this.playerPreferencesSignal().chilling.playMode === 'repeat' ? 'repeat' : 'advance',
  );
  /** Configurações do Player Personalizado (Modo Mapa vs Player, filtros Chilling vs Batalha e bloqueios). */
  readonly playerPreferences = this.playerPreferencesSignal.asReadonly();

  constructor() {
    this.privacy.registerNonEssentialStorageKey(
      AUDIO_MUTED_STORAGE_KEY,
      AUDIO_SFX_STORAGE_KEY,
      AUDIO_MUSIC_STORAGE_KEY,
      AUDIO_MUSIC_VOLUME_STORAGE_KEY,
      AUDIO_BACKGROUND_MUSIC_MODE_STORAGE_KEY,
      AUDIO_BACKGROUND_SFX_MODE_STORAGE_KEY,
      AUDIO_MUSIC_SELECTION_STORAGE_KEY,
      AUDIO_MUSIC_END_BEHAVIOR_STORAGE_KEY,
      AUDIO_PLAYER_PREFERENCES_STORAGE_KEY,
    );
    this.mutedSignal.set(this.readBooleanFlag(AUDIO_MUTED_STORAGE_KEY, false));
    this.sfxEnabledSignal.set(this.readBooleanFlag(AUDIO_SFX_STORAGE_KEY, true));
    this.musicEnabledSignal.set(this.readBooleanFlag(AUDIO_MUSIC_STORAGE_KEY, true));
    this.musicVolumeSignal.set(
      this.readNumericValue(AUDIO_MUSIC_VOLUME_STORAGE_KEY, DEFAULT_MUSIC_VOLUME),
    );
    this.backgroundMusicModeSignal.set(
      this.readBackgroundMode(
        AUDIO_BACKGROUND_MUSIC_MODE_STORAGE_KEY,
        DEFAULT_BACKGROUND_MUSIC_MODE,
      ),
    );
    this.backgroundSfxModeSignal.set(
      this.readBackgroundMode(AUDIO_BACKGROUND_SFX_MODE_STORAGE_KEY, DEFAULT_BACKGROUND_SFX_MODE),
    );
    this.musicSelectionSignal.set(
      parseMusicSelection(this.readStorageItem(AUDIO_MUSIC_SELECTION_STORAGE_KEY)),
    );
    const legacyEndBehavior = parseMusicEndBehavior(
      this.readStorageItem(AUDIO_MUSIC_END_BEHAVIOR_STORAGE_KEY),
    );
    this.playerPreferencesSignal.set(
      this.readPlayerPreferences(AUDIO_PLAYER_PREFERENCES_STORAGE_KEY, legacyEndBehavior),
    );
  }

  setMusicSelection(selection: MusicSelection): void {
    const normalized = parseMusicSelection(selection);
    this.musicSelectionSignal.set(normalized);
    this.persistValue(AUDIO_MUSIC_SELECTION_STORAGE_KEY, normalized);
  }

  setMusicEndBehavior(behavior: MusicEndBehavior): void {
    const normalized = parseMusicEndBehavior(behavior);
    const current = this.playerPreferencesSignal();
    let playMode: MusicPoolPlayMode = 'repeat';
    if (normalized !== 'repeat') {
      playMode = current.chilling.playMode === 'shuffle' ? 'shuffle' : 'sequential';
    }
    this.persistValue(AUDIO_MUSIC_END_BEHAVIOR_STORAGE_KEY, normalized);
    this.updatePlayerPreferences({
      ...current,
      chilling: { ...current.chilling, playMode },
    });
  }

  setPlayerSource(source: MusicPlayerSource): void {
    this.setMusicSelection(MUSIC_SELECTION_ADAPTIVE);
    this.updatePlayerPreferences({ ...this.playerPreferencesSignal(), source });
  }

  setChillingFocus(chillingFocus: MusicChillingFocus): void {
    this.updatePlayerPreferences({ ...this.playerPreferencesSignal(), chillingFocus });
  }

  setPoolPlayMode(pool: MusicPool, playMode: MusicPoolPlayMode): void {
    const current = this.playerPreferencesSignal();
    const next: PlayerMusicPreferences = {
      ...current,
      [pool]: { ...current[pool], playMode },
    };
    this.updatePlayerPreferences(next);
    if (pool === 'chilling') {
      this.persistValue(
        AUDIO_MUSIC_END_BEHAVIOR_STORAGE_KEY,
        playMode === 'repeat' ? 'repeat' : 'advance',
      );
    }
  }

  setTrackAllowedInPool(
    pool: MusicPool,
    trackId: MusicTrackId,
    allowed: boolean,
  ): PoolTrackMutationResult {
    const result = setTrackAllowedInPool(this.playerPreferencesSignal(), pool, trackId, allowed);
    if (result.ok) {
      this.updatePlayerPreferences(result.preferences);
    }
    return result;
  }

  pinTrackInPool(pool: MusicPool, trackId: MusicTrackId | null): PoolTrackMutationResult {
    const result = setPoolPinnedTrack(this.playerPreferencesSignal(), pool, trackId);
    if (result.ok) {
      this.updatePlayerPreferences(result.preferences);
    }
    return result;
  }

  resetPlayerPreferences(): void {
    this.musicSelectionSignal.set(MUSIC_SELECTION_ADAPTIVE);
    this.persistValue(AUDIO_MUSIC_SELECTION_STORAGE_KEY, MUSIC_SELECTION_ADAPTIVE);
    this.persistValue(AUDIO_MUSIC_END_BEHAVIOR_STORAGE_KEY, DEFAULT_MUSIC_END_BEHAVIOR);
    this.updatePlayerPreferences(DEFAULT_PLAYER_MUSIC_PREFERENCES);
  }

  toggleMusicEndBehavior(): void {
    this.setMusicEndBehavior(this.musicEndBehavior() === 'repeat' ? 'advance' : 'repeat');
  }

  setBackgroundMusicMode(mode: BackgroundAudioMode): void {
    this.backgroundMusicModeSignal.set(mode);
    this.persistValue(AUDIO_BACKGROUND_MUSIC_MODE_STORAGE_KEY, mode);
  }

  setBackgroundSfxMode(mode: BackgroundAudioMode): void {
    this.backgroundSfxModeSignal.set(mode);
    this.persistValue(AUDIO_BACKGROUND_SFX_MODE_STORAGE_KEY, mode);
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

  private readBackgroundMode(key: string, fallback: BackgroundAudioMode): BackgroundAudioMode {
    const parsed = BackgroundAudioModeSchema.safeParse(this.readStorageItem(key));
    return parsed.success ? parsed.data : fallback;
  }

  private readNumericValue(key: string, fallback: number): number {
    const raw = this.readStorageItem(key);
    if (raw === null) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clampVolume(parsed) : fallback;
  }

  private updatePlayerPreferences(next: PlayerMusicPreferences): void {
    const sanitized = parsePlayerMusicPreferences(next);
    this.playerPreferencesSignal.set(sanitized);
    this.persistValue(AUDIO_PLAYER_PREFERENCES_STORAGE_KEY, JSON.stringify(sanitized));
  }

  private readPlayerPreferences(
    key: string,
    legacyEndBehavior: MusicEndBehavior,
  ): PlayerMusicPreferences {
    const raw = this.readStorageItem(key);
    if (!raw) {
      if (legacyEndBehavior === 'advance') {
        return {
          ...DEFAULT_PLAYER_MUSIC_PREFERENCES,
          chilling: { ...DEFAULT_PLAYER_MUSIC_PREFERENCES.chilling, playMode: 'sequential' },
        };
      }
      return DEFAULT_PLAYER_MUSIC_PREFERENCES;
    }
    try {
      return parsePlayerMusicPreferences(JSON.parse(raw));
    } catch {
      return DEFAULT_PLAYER_MUSIC_PREFERENCES;
    }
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
