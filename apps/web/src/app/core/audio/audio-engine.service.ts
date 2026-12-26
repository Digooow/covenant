import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, OnDestroy, PLATFORM_ID, inject } from '@angular/core';
import { resolveBackgroundVolumeFactor } from '@covenant/shared';
import { AudioStore } from '../stores/audio.store';
import { QualityStore } from '../stores/quality.store';
import { WindowFocusStore } from '../stores/window-focus.store';

export type UiToneKind = 'click' | 'confirm' | 'portal' | 'levelup' | 'rune' | 'alert' | 'war';

interface ToneProfile {
  readonly startHz: number;
  readonly endHz: number;
  readonly durationSec: number;
  readonly peakGain: number;
  readonly wave: OscillatorType;
}

const UI_TONE_PROFILES: Readonly<Record<UiToneKind, ToneProfile>> = {
  click: { startHz: 660, endHz: 880, durationSec: 0.045, peakGain: 0.035, wave: 'triangle' },
  confirm: { startHz: 520, endHz: 780, durationSec: 0.08, peakGain: 0.045, wave: 'sine' },
  portal: { startHz: 240, endHz: 520, durationSec: 0.11, peakGain: 0.045, wave: 'sine' },
  levelup: { startHz: 460, endHz: 920, durationSec: 0.13, peakGain: 0.05, wave: 'sine' },
  rune: { startHz: 420, endHz: 960, durationSec: 0.12, peakGain: 0.05, wave: 'triangle' },
  alert: { startHz: 540, endHz: 270, durationSec: 0.16, peakGain: 0.06, wave: 'sawtooth' },
  war: { startHz: 180, endHz: 360, durationSec: 0.22, peakGain: 0.065, wave: 'sawtooth' },
};

@Injectable({ providedIn: 'root' })
export class AudioEngineService implements OnDestroy {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly doc = inject(DOCUMENT);
  private readonly audioStore = inject(AudioStore);
  private readonly quality = inject(QualityStore);
  private readonly windowFocus = inject(WindowFocusStore);

  private audioCtx: AudioContext | null = null;

  private readonly onVisibilityChange = () => {
    if (!this.audioCtx) {
      return;
    }
    const keepsSfxInBackground = this.audioStore.backgroundSfxMode() !== 'off';
    if (this.doc.hidden && !keepsSfxInBackground && this.audioCtx.state === 'running') {
      void this.audioCtx.suspend().catch(() => undefined);
      return;
    }
    if (
      !this.doc.hidden &&
      !this.audioStore.muted() &&
      this.audioStore.sfxEnabled() &&
      this.audioCtx.state === 'suspended'
    ) {
      void this.audioCtx.resume().catch(() => undefined);
    }
  };

  constructor() {
    if (this.isBrowser) {
      this.doc.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  playUiTone(kind: UiToneKind): void {
    if (
      !this.isBrowser ||
      this.audioStore.muted() ||
      !this.audioStore.sfxEnabled() ||
      this.quality.tier() === 'lite' ||
      this.quality.reducedMotion()
    ) {
      return;
    }

    const volumeFactor = resolveBackgroundVolumeFactor(
      this.audioStore.backgroundSfxMode(),
      this.windowFocus.isInBackground(),
    );
    if (volumeFactor <= 0) return;

    const ctx = this.ensureAudioContext();
    if (!ctx) return;

    const profile = UI_TONE_PROFILES[kind];
    const peakGain = Math.max(0.0002, profile.peakGain * volumeFactor);
    let osc: OscillatorNode | null = null;
    let gain: GainNode | null = null;
    try {
      const now = ctx.currentTime;
      osc = ctx.createOscillator();
      gain = ctx.createGain();
      const createdOsc = osc;
      const createdGain = gain;
      createdOsc.type = profile.wave;
      createdOsc.frequency.setValueAtTime(profile.startHz, now);
      createdOsc.frequency.exponentialRampToValueAtTime(profile.endHz, now + profile.durationSec);
      createdGain.gain.setValueAtTime(0.0001, now);
      createdGain.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
      createdGain.gain.exponentialRampToValueAtTime(0.0001, now + profile.durationSec);
      createdOsc.onended = () => {
        createdOsc.disconnect();
        createdGain.disconnect();
      };
      createdOsc.connect(createdGain);
      createdGain.connect(ctx.destination);
      createdOsc.start(now);
      createdOsc.stop(now + profile.durationSec + 0.01);
    } catch {
      osc?.disconnect();
      gain?.disconnect();
      return;
    }
  }

  ngOnDestroy(): void {
    if (this.isBrowser) {
      this.doc.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
  }

  private ensureAudioContext(): AudioContext | null {
    if (!this.isBrowser) return null;
    if (this.audioCtx) {
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => undefined);
      }
      return this.audioCtx;
    }
    const webkitCtor: unknown = Reflect.get(globalThis, 'webkitAudioContext');
    const Ctor =
      globalThis.AudioContext ??
      (typeof webkitCtor === 'function' ? (webkitCtor as typeof AudioContext) : undefined);
    if (typeof Ctor !== 'function') return null;
    try {
      this.audioCtx = new Ctor();
      return this.audioCtx;
    } catch {
      return null;
    }
  }
}
