import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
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

export const AUDIO_MUTED_STORAGE_KEY = 'covenant_audio_muted';
export const AUDIO_SFX_STORAGE_KEY = 'covenant_audio_sfx';
export const AUDIO_MUSIC_STORAGE_KEY = 'covenant_audio_music';
export const AUDIO_MUSIC_VOLUME_STORAGE_KEY = 'covenant_audio_music_volume';
export const AUDIO_BACKGROUND_MUSIC_MODE_STORAGE_KEY = 'backgroundMusicMode';
export const AUDIO_BACKGROUND_SFX_MODE_STORAGE_KEY = 'backgroundSfxMode';
export const AUDIO_MUSIC_SELECTION_STORAGE_KEY = 'covenant_audio_music_selection';
export const AUDIO_MUSIC_END_BEHAVIOR_STORAGE_KEY = 'covenant_audio_music_end_behavior';
export const AUDIO_PLAYER_PREFERENCES_STORAGE_KEY = 'covenant_audio_player_prefs';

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
  private readonly backgroundMusicModeSignal = signal<BackgroundAudioMode>(
    DEFAULT_BACKGROUND_MUSIC_MODE,
  );
  private readonly backgroundSfxModeSignal = signal<BackgroundAudioMode>(
    DEFAULT_BACKGROUND_SFX_MODE,
  );
  private readonly musicSelectionSignal = signal<MusicSelection>(MUSIC_SELECTION_ADAPTIVE);
  private readonly musicEndBehaviorSignal = signal<MusicEndBehavior>(DEFAULT_MUSIC_END_BEHAVIOR);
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
  /** `repeat` repete a faixa atual; `advance` avança para a próxima faixa ao terminar. */
  readonly musicEndBehavior = this.musicEndBehaviorSignal.asReadonly();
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
    this.musicEndBehaviorSignal.set(
      parseMusicEndBehavior(this.readStorageItem(AUDIO_MUSIC_END_BEHAVIOR_STORAGE_KEY)),
    );
    this.playerPreferencesSignal.set(
      this.readPlayerPreferences(AUDIO_PLAYER_PREFERENCES_STORAGE_KEY),
    );
  }

  setMusicSelection(selection: MusicSelection): void {
    const normalized = parseMusicSelection(selection);
    this.musicSelectionSignal.set(normalized);
    this.persistValue(AUDIO_MUSIC_SELECTION_STORAGE_KEY, normalized);
  }

  setMusicEndBehavior(behavior: MusicEndBehavior): void {
    const normalized = parseMusicEndBehavior(behavior);
    this.musicEndBehaviorSignal.set(normalized);
    this.persistValue(AUDIO_MUSIC_END_BEHAVIOR_STORAGE_KEY, normalized);
    const playMode: MusicPoolPlayMode = normalized === 'repeat' ? 'repeat' : 'sequential';
    this.updatePlayerPreferences({
      ...this.playerPreferencesSignal(),
      chilling: { ...this.playerPreferencesSignal().chilling, playMode },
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
      const syncedBehavior: MusicEndBehavior = playMode === 'repeat' ? 'repeat' : 'advance';
      this.musicEndBehaviorSignal.set(syncedBehavior);
      this.persistValue(AUDIO_MUSIC_END_BEHAVIOR_STORAGE_KEY, syncedBehavior);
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
    this.setMusicEndBehavior('repeat');
    this.updatePlayerPreferences(DEFAULT_PLAYER_MUSIC_PREFERENCES);
  }

  toggleMusicEndBehavior(): void {
    const next: MusicEndBehavior =
      this.musicEndBehaviorSignal() === 'repeat' ? 'advance' : 'repeat';
    this.setMusicEndBehavior(next);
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

  private readPlayerPreferences(key: string): PlayerMusicPreferences {
    const raw = this.readStorageItem(key);
    if (!raw) {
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
