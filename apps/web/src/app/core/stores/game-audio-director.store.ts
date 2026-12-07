import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import {
  type AmbientMusicActivity,
  type CharacterOriginKey,
  type CityId,
  type GameAudioEvent,
  type GameMusicState,
  INITIAL_GAME_MUSIC_STATE,
  MUSIC_POOL_LABELS,
  MUSIC_SELECTION_ADAPTIVE,
  type MusicPool,
  type MusicSelection,
  type MusicTrackId,
  type PoolTrackMutationResult,
  type RegionId,
  type WorldTimeOfDay,
  applyGameAudioEvent,
  mapRouteUrlToScreenContext,
  resolveActiveMusicPool,
  resolveBackgroundVolumeFactor,
  resolveNextMusicSelection,
  resolvePlayableMusicResolution,
} from '@covenant/shared';
import { filter } from 'rxjs';
import { AudioEngineService } from '../audio/audio-engine.service';
import { MusicPlayerService } from '../audio/music-player.service';
import { AudioStore } from './audio.store';
import { WindowFocusStore } from './window-focus.store';

export interface AudioTransitionLogEntry {
  readonly id: number;
  readonly trackTitle: string;
  readonly contextLabel: string;
  readonly reason: string;
  readonly occurredAt: string;
}

const MAX_AUDIO_HISTORY = 8;

@Injectable({ providedIn: 'root' })
export class GameAudioDirectorStore {
  private readonly router = inject(Router);
  private readonly audioStore = inject(AudioStore);
  private readonly audioEngine = inject(AudioEngineService);
  private readonly musicPlayer = inject(MusicPlayerService);
  private readonly windowFocus = inject(WindowFocusStore);
  readonly audio = this.audioStore;

  private readonly stateSignal = signal<GameMusicState>(INITIAL_GAME_MUSIC_STATE);
  private readonly historySignal = signal<readonly AudioTransitionLogEntry[]>([]);
  private readonly playerDialogOpenSignal = signal(false);
  private nextEntryId = 1;

  readonly state = this.stateSignal.asReadonly();
  readonly playerPreferences = this.audioStore.playerPreferences;
  readonly playerDialogOpen = this.playerDialogOpenSignal.asReadonly();
  readonly activePool = computed(() => resolveActiveMusicPool(this.stateSignal()));
  readonly activePoolLabel = computed(() => MUSIC_POOL_LABELS[this.activePool()]);
  readonly resolution = computed(() =>
    resolvePlayableMusicResolution(
      this.stateSignal(),
      this.audioStore.musicSelection(),
      this.audioStore.musicEndBehavior(),
      this.audioStore.playerPreferences(),
    ),
  );
  readonly musicSelection = this.audioStore.musicSelection;
  readonly musicEndBehavior = this.audioStore.musicEndBehavior;
  readonly activeTrack = computed(() => this.resolution().track);
  readonly transitionReason = computed(() => this.resolution().reason);
  readonly contextLabel = computed(() => this.resolution().contextLabel);
  readonly playbackStatus = this.musicPlayer.playbackStatus;
  readonly unlocked = this.musicPlayer.unlocked;
  readonly isAwaitingGesture = computed(
    () =>
      this.playbackStatus() === 'awaiting-gesture' ||
      (!this.unlocked() && this.playbackStatus() === 'idle'),
  );
  readonly history = this.historySignal.asReadonly();

  constructor() {
    this.dispatch({
      type: 'screen.changed',
      screen: mapRouteUrlToScreenContext(this.router.url),
    });

    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        this.dispatch({
          type: 'screen.changed',
          screen: mapRouteUrlToScreenContext(event.urlAfterRedirects),
        });
      });

    this.musicPlayer.trackEnded$.pipe(takeUntilDestroyed()).subscribe(() => {
      this.handleTrackEnded();
    });

    effect(() => {
      this.syncPlayerWithCurrentResolution();
    });
  }

  dispatch(event: GameAudioEvent): void {
    const previousResolution = this.resolution();
    const nextState = applyGameAudioEvent(this.stateSignal(), event);
    this.stateSignal.set(nextState);
    const nextResolution = this.resolution();

    if (event.type === 'player.attacked') {
      this.audioEngine.playUiTone('alert');
    } else if (event.type === 'war.started') {
      this.audioEngine.playUiTone('war');
    }

    if (
      previousResolution.track.id !== nextResolution.track.id ||
      previousResolution.reason !== nextResolution.reason
    ) {
      this.recordTransition(
        nextResolution.track.title,
        nextResolution.contextLabel,
        nextResolution.reason,
      );
    }
  }

  unlockFromUserGesture(): void {
    this.musicPlayer.unlockFromUserGesture();
  }

  openPlayerDialog(): void {
    this.unlockFromUserGesture();
    this.playerDialogOpenSignal.set(true);
  }
  closePlayerDialog(): void {
    this.playerDialogOpenSignal.set(false);
  }
  selectMusic(selection: MusicSelection): void {
    this.audioStore.setMusicSelection(selection);
    this.unlockFromUserGesture();
    const current = this.resolution();
    this.recordTransition(current.track.title, current.contextLabel, current.reason);
  }
  skipToNextTrack(): void {
    this.selectMusic(
      resolveNextMusicSelection(
        this.audioStore.musicSelection(),
        this.activeTrack().id,
        this.audioStore.playerPreferences(),
      ),
    );
  }
  advanceActivePlaylist(): void {
    const pool = this.activePool();
    if (this.audioStore.musicSelection() === MUSIC_SELECTION_ADAPTIVE) {
      if (this.audioStore.playerPreferences()[pool].playMode === 'repeat') {
        this.audioStore.setPoolPlayMode(pool, 'sequential');
      }
      this.dispatch({ type: 'track.ended' });
      this.syncPlayerWithCurrentResolution();
      this.unlockFromUserGesture();
      return;
    }
    this.skipToNextTrack();
  }
  setTrackAllowed(
    pool: MusicPool,
    trackId: MusicTrackId,
    allowed: boolean,
  ): PoolTrackMutationResult {
    const result = this.audioStore.setTrackAllowedInPool(pool, trackId, allowed);
    if (result.ok && !allowed && this.audioStore.musicSelection() === trackId) {
      this.audioStore.setMusicSelection(MUSIC_SELECTION_ADAPTIVE);
    }
    this.unlockFromUserGesture();
    return result;
  }
  pinTrackInPool(pool: MusicPool, trackId: MusicTrackId | null): PoolTrackMutationResult {
    const result = this.audioStore.pinTrackInPool(pool, trackId);
    if (result.ok && trackId !== null && pool === this.activePool()) {
      this.audioStore.setPlayerSource('custom');
      this.audioStore.setMusicSelection(MUSIC_SELECTION_ADAPTIVE);
    }
    this.unlockFromUserGesture();
    return result;
  }
  excludeCurrentTrack(): PoolTrackMutationResult {
    const track = this.activeTrack();
    return this.setTrackAllowed(track.pool, track.id, false);
  }
  setAmbientActivity(activity: AmbientMusicActivity): void {
    this.dispatch({ type: 'activity.changed', activity });
  }
  toggleMusicEndBehavior(): void {
    this.audioStore.toggleMusicEndBehavior();
    this.unlockFromUserGesture();
  }
  previewOrigin(originKey: CharacterOriginKey): void {
    this.dispatch({ type: 'origin.previewed', originKey });
  }
  enterWorld(params: {
    readonly regionId: RegionId;
    readonly cityId?: CityId | null;
    readonly timeOfDay?: WorldTimeOfDay;
    readonly inSubterraneanLayer?: boolean;
  }): void {
    this.dispatch({ type: 'world.entered', ...params });
  }
  enterRegion(regionId: RegionId): void {
    this.dispatch({ type: 'region.entered', regionId });
  }
  enterCity(cityId: CityId): void {
    this.dispatch({ type: 'city.entered', cityId });
  }
  exitCity(): void {
    this.dispatch({ type: 'city.exited' });
  }
  setTimeOfDay(timeOfDay: WorldTimeOfDay): void {
    this.dispatch({ type: 'time.changed', timeOfDay });
  }
  setSubterraneanLayer(inSubterraneanLayer: boolean): void {
    this.dispatch({ type: 'layer.changed', inSubterraneanLayer });
  }
  enterPvp(): void {
    this.dispatch({ type: 'pvp.entered' });
  }
  exitPvp(): void {
    this.dispatch({ type: 'pvp.exited' });
  }
  notifyAttackedByPlayer(attackerName?: string): void {
    this.dispatch({ type: 'player.attacked', attackerName });
  }
  setWarActive(active: boolean, zoneName?: string): void {
    this.dispatch(active ? { type: 'war.started', zoneName } : { type: 'war.ended' });
  }
  clearCombat(): void {
    this.dispatch({ type: 'combat.ended' });
  }

  private handleTrackEnded(): void {
    const current = this.resolution();
    if (current.track.endBehavior !== 'advance') {
      return;
    }
    if (
      current.track.urgentInterrupt ||
      this.audioStore.musicSelection() === MUSIC_SELECTION_ADAPTIVE
    ) {
      this.dispatch({ type: 'track.ended' });
      this.syncPlayerWithCurrentResolution();
      return;
    }
    this.skipToNextTrack();
  }

  private syncPlayerWithCurrentResolution(): void {
    const current = this.resolution();
    const backgroundMode = this.audioStore.backgroundMusicMode();
    const volumeFactor = resolveBackgroundVolumeFactor(
      backgroundMode,
      this.windowFocus.isInBackground(),
    );
    this.musicPlayer.syncTrack({
      track: current.track,
      enabled: this.audioStore.musicEnabled(),
      muted: this.audioStore.muted(),
      masterVolume: this.audioStore.musicVolume() * volumeFactor,
      keepPlayingWhenHidden: backgroundMode !== 'off',
    });
  }

  private recordTransition(trackTitle: string, contextLabel: string, reason: string): void {
    const entry: AudioTransitionLogEntry = {
      id: this.nextEntryId,
      trackTitle,
      contextLabel,
      reason,
      occurredAt: new Date().toISOString(),
    };
    this.nextEntryId += 1;
    this.historySignal.update((prev) => [entry, ...prev].slice(0, MAX_AUDIO_HISTORY));
  }
}
