import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, OnDestroy, PLATFORM_ID, inject, signal } from '@angular/core';
import type { MusicTrackId, MusicTrackSpec } from '@covenant/shared';
import { Subject } from 'rxjs';
import {
  AUDIO_ELEMENT_FACTORY,
  type AudioDeckHandle,
  type MusicPlaybackTarget,
  type MusicPlaybackStatus,
  MusicCrossfadeController,
  clampUnitGain,
  hasBrowserActivation,
  isNotAllowedError,
} from './music-crossfade.util';

export {
  AUDIO_ELEMENT_FACTORY,
  type AudioDeckHandle,
  type AudioElementFactory,
  type MusicPlaybackStatus,
  type MusicPlaybackTarget,
} from './music-crossfade.util';

@Injectable({ providedIn: 'root' })
export class MusicPlayerService implements OnDestroy {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly doc = inject(DOCUMENT);
  private readonly createDeck = inject(AUDIO_ELEMENT_FACTORY);
  private readonly crossfade = new MusicCrossfadeController();

  private readonly playbackStatusSignal = signal<MusicPlaybackStatus>('idle');
  private readonly currentTrackIdSignal = signal<MusicTrackId | null>(null);
  private readonly unlockedSignal = signal(false);
  private readonly trackEndedSubject = new Subject<MusicTrackId>();

  readonly playbackStatus = this.playbackStatusSignal.asReadonly();
  readonly currentTrackId = this.currentTrackIdSignal.asReadonly();
  readonly unlocked = this.unlockedSignal.asReadonly();
  readonly trackEnded$ = this.trackEndedSubject.asObservable();

  private readonly decks: [AudioDeckHandle | null, AudioDeckHandle | null] = [null, null];
  private readonly deckEndedHandlers: readonly [() => void, () => void] = [
    () => this.handleDeckEnded(0),
    () => this.handleDeckEnded(1),
  ];
  private activeIndex: 0 | 1 = 0;
  private activeSource: string | null = null;
  private pendingSource: string | null = null;
  private latestTarget: MusicPlaybackTarget | null = null;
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
    this.crossfade.finishIfHidden(this.doc.hidden);
    this.reapplyLatestTarget();
  };

  constructor() {
    if (this.isBrowser) {
      if (hasBrowserActivation()) {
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
    this.crossfade.clear();
    if (this.isBrowser) {
      this.doc.removeEventListener('visibilitychange', this.onVisibilityChange);
      this.unbindGestureUnlockListeners();
    }
    this.disposeDeck(0);
    this.disposeDeck(1);
    this.activeSource = null;
    this.pendingSource = null;
    this.trackEndedSubject.complete();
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
      this.resumeOrAdjustActiveDeck(activeDeck, target.track, desiredVolume);
      return;
    }

    this.transitionToNewTrack(target.track, desiredVolume);
  }

  private resumeOrAdjustActiveDeck(
    deck: AudioDeckHandle,
    track: MusicTrackSpec,
    desiredVolume: number,
  ): void {
    deck.muted = false;
    deck.loop = track.loop;
    this.currentTrackIdSignal.set(track.id);
    if (!deck.paused) {
      const updatedFade = this.crossfade.updateTargetVolume(deck, desiredVolume, this.doc.hidden);
      if (!updatedFade) {
        deck.volume = desiredVolume;
      }
      this.playbackStatusSignal.set('playing');
      return;
    }
    this.crossfade.clear();
    deck.volume = desiredVolume;
    this.startDeckPlayback(deck, track.assetPath, () => {
      if (this.latestTarget?.track.assetPath === track.assetPath) {
        deck.loop = this.latestTarget.track.loop;
        deck.volume = clampUnitGain(this.latestTarget.track.gain * this.latestTarget.masterVolume);
      }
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

    this.crossfade.clear();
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

      const latestTarget =
        this.latestTarget?.track.assetPath === track.assetPath ? this.latestTarget : null;
      if (latestTarget) {
        incoming.loop = latestTarget.track.loop;
      }

      const outgoing = this.decks[outgoingIndex];
      const latestDesiredVolume = latestTarget
        ? clampUnitGain(latestTarget.track.gain * latestTarget.masterVolume)
        : desiredVolume;
      const fadeDurationMs = Math.max(track.fadeInMs, track.fadeOutMs);
      this.crossfade.start({
        incoming,
        outgoing,
        targetGain: latestDesiredVolume,
        durationMs: fadeDurationMs,
        immediate: this.doc.hidden,
      });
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

  private pauseAllDecks(status: MusicPlaybackStatus): void {
    this.playToken += 1;
    this.pendingSource = null;
    this.crossfade.clear();
    for (const deck of this.decks) {
      if (deck) {
        deck.pause();
        deck.volume = 0;
      }
    }
    this.playbackStatusSignal.set(status);
  }

  private ensureDeck(index: 0 | 1): AudioDeckHandle | null {
    if (!this.decks[index]) {
      const created = this.createDeck();
      if (created) {
        created.addEventListener?.('ended', this.deckEndedHandlers[index]);
        this.decks[index] = created;
      }
    }
    return this.decks[index];
  }

  private disposeDeck(index: 0 | 1): void {
    const deck = this.decks[index];
    if (!deck) return;
    deck.removeEventListener?.('ended', this.deckEndedHandlers[index]);
    deck.pause();
    deck.src = '';
    this.decks[index] = null;
  }

  private handleDeckEnded(deckIndex: 0 | 1): void {
    const target = this.latestTarget;
    if (
      !target ||
      deckIndex !== this.activeIndex ||
      this.pendingSource !== null ||
      this.activeSource !== target.track.assetPath ||
      target.track.loop ||
      target.track.endBehavior !== 'advance'
    ) {
      return;
    }
    if (target.muted || !target.enabled || target.masterVolume <= 0) {
      return;
    }
    if (this.doc.hidden && !target.keepPlayingWhenHidden) {
      return;
    }
    this.trackEndedSubject.next(target.track.id);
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
