import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, InjectionToken, OnDestroy, PLATFORM_ID, inject, signal } from '@angular/core';
import type { MusicTrackId, MusicTrackSpec } from '@covenant/shared';

export interface MusicPlaybackTarget {
  readonly track: MusicTrackSpec;
  readonly enabled: boolean;
  readonly muted: boolean;
  readonly masterVolume: number;
  /** Quando verdadeiro, a trilha continua tocando com a aba oculta (modos `low`/`keep`). */
  readonly keepPlayingWhenHidden?: boolean;
}

export type MusicPlaybackStatus = 'idle' | 'awaiting-gesture' | 'playing' | 'paused' | 'muted';

export interface AudioDeckHandle {
  src: string;
  loop: boolean;
  volume: number;
  muted: boolean;
  preload: string;
  paused: boolean;
  play(): Promise<void> | void;
  pause(): void;
}

export type AudioElementFactory = () => AudioDeckHandle | null;

export const AUDIO_ELEMENT_FACTORY = new InjectionToken<AudioElementFactory>(
  'AUDIO_ELEMENT_FACTORY',
  {
    providedIn: 'root',
    factory: () => () => {
      if (
        typeof globalThis.Audio !== 'function' ||
        globalThis.navigator?.userAgent?.includes('jsdom')
      ) {
        return null;
      }
      const element = new globalThis.Audio();
      element.preload = 'auto';
      return element;
    },
  },
);

const FADE_TICK_MS = 40;

function clampUnitGain(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function isNotAllowedError(error: unknown): boolean {
  return error instanceof Error && error.name === 'NotAllowedError';
}

@Injectable({ providedIn: 'root' })
export class MusicPlayerService implements OnDestroy {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly doc = inject(DOCUMENT);
  private readonly createDeck = inject(AUDIO_ELEMENT_FACTORY);

  private readonly playbackStatusSignal = signal<MusicPlaybackStatus>('idle');
  private readonly currentTrackIdSignal = signal<MusicTrackId | null>(null);
  private readonly unlockedSignal = signal(false);

  readonly playbackStatus = this.playbackStatusSignal.asReadonly();
  readonly currentTrackId = this.currentTrackIdSignal.asReadonly();
  readonly unlocked = this.unlockedSignal.asReadonly();

  private readonly decks: [AudioDeckHandle | null, AudioDeckHandle | null] = [null, null];
  private activeIndex: 0 | 1 = 0;
  private activeSource: string | null = null;
  private pendingSource: string | null = null;
  private latestTarget: MusicPlaybackTarget | null = null;
  private fadeTimer: ReturnType<typeof setInterval> | null = null;
  private gestureListenersBound = false;
  private playToken = 0;

  private readonly onGesture = () => {
    this.unlockFromUserGesture();
  };

  private readonly onVisibilityChange = () => {
    if (this.doc.hidden && !this.latestTarget?.keepPlayingWhenHidden) {
      this.pauseAllDecks('paused');
      return;
    }
    this.reapplyLatestTarget();
  };

  constructor() {
    if (this.isBrowser) {
      if (this.hasBrowserActivation()) {
        this.unlockedSignal.set(true);
      }
      this.doc.addEventListener('visibilitychange', this.onVisibilityChange);
      this.bindGestureUnlockListeners();
    }
  }

  syncTrack(target: MusicPlaybackTarget): void {
    this.latestTarget = target;
    if (!this.isBrowser) {
      return;
    }
    this.applyTarget(target);
  }

  unlockFromUserGesture(): void {
    if (!this.unlockedSignal()) {
      this.unlockedSignal.set(true);
    }
    this.unbindGestureUnlockListeners();
    this.reapplyLatestTarget();
  }

  ngOnDestroy(): void {
    this.playToken += 1;
    this.clearFadeTimer();
    if (this.isBrowser) {
      this.doc.removeEventListener('visibilitychange', this.onVisibilityChange);
      this.unbindGestureUnlockListeners();
    }
    this.disposeDeck(0);
    this.disposeDeck(1);
    this.activeSource = null;
    this.pendingSource = null;
  }

  private reapplyLatestTarget(): void {
    if (this.latestTarget) {
      this.applyTarget(this.latestTarget);
    }
  }

  private applyTarget(target: MusicPlaybackTarget): void {
    if (target.muted || !target.enabled || target.masterVolume <= 0) {
      this.pauseAllDecks(target.muted ? 'muted' : 'paused');
      return;
    }

    if (!this.unlockedSignal()) {
      this.playbackStatusSignal.set('awaiting-gesture');
      return;
    }

    if (this.doc.hidden && !target.keepPlayingWhenHidden) {
      this.pauseAllDecks('paused');
      return;
    }

    if (this.pendingSource === target.track.assetPath) {
      return;
    }

    const desiredVolume = clampUnitGain(target.track.gain * target.masterVolume);
    const activeDeck = this.decks[this.activeIndex];

    if (activeDeck && this.activeSource === target.track.assetPath) {
      this.resumeOrAdjustActiveDeck(activeDeck, target.track.id, desiredVolume);
      return;
    }

    this.transitionToNewTrack(target.track, desiredVolume);
  }

  private resumeOrAdjustActiveDeck(
    deck: AudioDeckHandle,
    trackId: MusicTrackId,
    desiredVolume: number,
  ): void {
    deck.muted = false;
    this.currentTrackIdSignal.set(trackId);
    if (!deck.paused) {
      if (this.fadeTimer === null) {
        deck.volume = desiredVolume;
      }
      this.playbackStatusSignal.set('playing');
      return;
    }
    deck.volume = desiredVolume;
    this.startDeckPlayback(deck, deck.src, () => {
      this.playbackStatusSignal.set('playing');
    });
  }

  private transitionToNewTrack(track: MusicTrackSpec, desiredVolume: number): void {
    const incomingIndex: 0 | 1 = this.activeIndex === 0 ? 1 : 0;
    const outgoingIndex = this.activeIndex;
    const incoming = this.ensureDeck(incomingIndex);
    if (!incoming) {
      this.playbackStatusSignal.set('paused');
      return;
    }

    this.clearFadeTimer();
    incoming.pause();
    incoming.src = track.assetPath;
    incoming.loop = track.loop;
    incoming.muted = false;
    incoming.volume = 0;

    this.startDeckPlayback(incoming, track.assetPath, () => {
      this.activeIndex = incomingIndex;
      this.activeSource = track.assetPath;
      this.currentTrackIdSignal.set(track.id);
      this.playbackStatusSignal.set('playing');

      const outgoing = this.decks[outgoingIndex];
      const fadeDurationMs = Math.max(track.fadeInMs, track.fadeOutMs);
      this.runCrossfade(incoming, outgoing, desiredVolume, fadeDurationMs);
    });
  }

  private startDeckPlayback(
    deck: AudioDeckHandle,
    sourcePath: string,
    onStarted: () => void,
  ): void {
    this.playToken += 1;
    const token = this.playToken;
    this.pendingSource = sourcePath;

    try {
      const result = deck.play();
      if (result && typeof result.then === 'function') {
        void result
          .then(() => {
            if (token !== this.playToken) return;
            this.pendingSource = null;
            this.unlockedSignal.set(true);
            onStarted();
          })
          .catch((error: unknown) => {
            if (token !== this.playToken) return;
            this.pendingSource = null;
            deck.pause();
            if (isNotAllowedError(error)) {
              this.unlockedSignal.set(false);
              this.bindGestureUnlockListeners();
              this.playbackStatusSignal.set('awaiting-gesture');
              return;
            }
            this.playbackStatusSignal.set('paused');
          });
        return;
      }
      this.pendingSource = null;
      this.unlockedSignal.set(true);
      onStarted();
    } catch {
      this.pendingSource = null;
      this.playbackStatusSignal.set('awaiting-gesture');
    }
  }

  private runCrossfade(
    incoming: AudioDeckHandle,
    outgoing: AudioDeckHandle | null,
    targetGain: number,
    durationMs: number,
  ): void {
    const steps = Math.max(1, Math.round(durationMs / FADE_TICK_MS));
    const startOutgoingGain = outgoing && !outgoing.paused ? outgoing.volume : 0;
    let currentStep = 0;

    this.fadeTimer = setInterval(() => {
      currentStep += 1;
      const ratio = Math.min(1, currentStep / steps);
      incoming.volume = clampUnitGain(targetGain * ratio);
      if (outgoing && startOutgoingGain > 0) {
        outgoing.volume = clampUnitGain(startOutgoingGain * (1 - ratio));
      }
      if (ratio >= 1) {
        this.clearFadeTimer();
        if (outgoing && outgoing !== incoming) {
          outgoing.pause();
          outgoing.volume = 0;
        }
      }
    }, FADE_TICK_MS);
  }

  private pauseAllDecks(status: MusicPlaybackStatus): void {
    this.playToken += 1;
    this.pendingSource = null;
    this.clearFadeTimer();
    for (const deck of this.decks) {
      if (deck) {
        deck.pause();
        deck.volume = 0;
      }
    }
    this.playbackStatusSignal.set(status);
  }

  private ensureDeck(index: 0 | 1): AudioDeckHandle | null {
    this.decks[index] ??= this.createDeck();
    return this.decks[index];
  }

  private disposeDeck(index: 0 | 1): void {
    const deck = this.decks[index];
    if (!deck) return;
    deck.pause();
    deck.src = '';
    this.decks[index] = null;
  }

  private clearFadeTimer(): void {
    if (this.fadeTimer !== null) {
      clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
  }

  private hasBrowserActivation(): boolean {
    const activation = (globalThis.navigator as { userActivation?: { hasBeenActive?: boolean } })
      ?.userActivation;
    return Boolean(activation?.hasBeenActive);
  }

  private bindGestureUnlockListeners(): void {
    if (!this.isBrowser || this.gestureListenersBound) {
      return;
    }
    this.gestureListenersBound = true;
    this.doc.addEventListener('click', this.onGesture, { passive: true });
    this.doc.addEventListener('keydown', this.onGesture, { passive: true });
  }

  private unbindGestureUnlockListeners(): void {
    if (!this.isBrowser || !this.gestureListenersBound) {
      return;
    }
    this.gestureListenersBound = false;
    this.doc.removeEventListener('click', this.onGesture);
    this.doc.removeEventListener('keydown', this.onGesture);
  }
}
