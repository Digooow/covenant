import { InjectionToken } from '@angular/core';
import type { MusicTrackSpec } from '@covenant/shared';

export interface AudioDeckHandle {
  src: string;
  loop: boolean;
  volume: number;
  muted: boolean;
  preload: string;
  paused: boolean;
  play(): Promise<void> | void;
  pause(): void;
  addEventListener?(type: 'ended', listener: () => void): void;
  removeEventListener?(type: 'ended', listener: () => void): void;
}

export interface MusicPlaybackTarget {
  readonly track: MusicTrackSpec;
  readonly enabled: boolean;
  readonly muted: boolean;
  readonly masterVolume: number;
  /** Quando verdadeiro, a trilha continua tocando com a aba oculta (modos `low`/`keep`). */
  readonly keepPlayingWhenHidden?: boolean;
}

export type MusicPlaybackStatus = 'idle' | 'awaiting-gesture' | 'playing' | 'paused' | 'muted';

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

export function isNotAllowedError(error: unknown): boolean {
  return error instanceof Error && error.name === 'NotAllowedError';
}

export function hasBrowserActivation(): boolean {
  const activation = (globalThis.navigator as { userActivation?: { hasBeenActive?: boolean } })
    ?.userActivation;
  return Boolean(activation?.hasBeenActive);
}

interface ActiveCrossfade {
  readonly incoming: AudioDeckHandle;
  readonly outgoing: AudioDeckHandle | null;
  readonly startOutgoingGain: number;
  readonly startedAtMs: number;
  readonly durationMs: number;
  targetGain: number;
}

const FADE_TICK_MS = 40;

export function clampUnitGain(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export class MusicCrossfadeController {
  private fadeTimer: ReturnType<typeof setInterval> | null = null;
  private activeFade: ActiveCrossfade | null = null;

  start(params: {
    readonly incoming: AudioDeckHandle;
    readonly outgoing: AudioDeckHandle | null;
    readonly targetGain: number;
    readonly durationMs: number;
    readonly immediate: boolean;
  }): void {
    this.clear();
    const startOutgoingGain =
      params.outgoing && !params.outgoing.paused ? params.outgoing.volume : 0;
    this.activeFade = {
      incoming: params.incoming,
      outgoing: params.outgoing,
      startOutgoingGain,
      startedAtMs: Date.now(),
      durationMs: Math.max(1, params.durationMs),
      targetGain: params.targetGain,
    };

    if (params.immediate) {
      this.finish();
      return;
    }

    this.fadeTimer = setInterval(() => {
      this.tick(false);
    }, FADE_TICK_MS);
  }

  updateTargetVolume(deck: AudioDeckHandle, desiredVolume: number, immediate: boolean): boolean {
    if (this.activeFade?.incoming !== deck) {
      return false;
    }
    this.activeFade.targetGain = desiredVolume;
    if (immediate) {
      this.finish();
    }
    return true;
  }

  finishIfHidden(isHidden: boolean): void {
    if (isHidden && this.activeFade) {
      this.finish();
    }
  }

  clear(): void {
    this.activeFade = null;
    if (this.fadeTimer !== null) {
      clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
  }

  private tick(forceFinish: boolean): void {
    const fade = this.activeFade;
    if (!fade) {
      this.clear();
      return;
    }
    const elapsed = Math.max(0, Date.now() - fade.startedAtMs);
    const ratio = forceFinish ? 1 : Math.min(1, elapsed / fade.durationMs);
    fade.incoming.volume = clampUnitGain(fade.targetGain * ratio);
    if (fade.outgoing && fade.outgoing !== fade.incoming && fade.startOutgoingGain > 0) {
      fade.outgoing.volume = clampUnitGain(fade.startOutgoingGain * (1 - ratio));
    }
    if (ratio >= 1) {
      this.finish();
    }
  }

  private finish(): void {
    const fade = this.activeFade;
    this.clear();
    if (!fade) {
      return;
    }
    fade.incoming.volume = clampUnitGain(fade.targetGain);
    if (fade.outgoing && fade.outgoing !== fade.incoming) {
      fade.outgoing.pause();
      fade.outgoing.volume = 0;
    }
  }
}
