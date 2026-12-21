import { DOCUMENT } from '@angular/common';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { BackgroundAudioMode, HardwareTier } from '@covenant/shared';
import { AudioStore } from '../stores/audio.store';
import { QualityStore } from '../stores/quality.store';
import { WindowFocusStore } from '../stores/window-focus.store';
import { AudioEngineService } from './audio-engine.service';

class FakeAudioParam {
  readonly setValueAtTime = vi.fn();
  readonly exponentialRampToValueAtTime = vi.fn();
}

class FakeAudioNode {
  readonly connect = vi.fn();
  readonly disconnect = vi.fn();
}

class FakeOscillator extends FakeAudioNode {
  type: OscillatorType = 'sine';
  readonly frequency = new FakeAudioParam();
  readonly start = vi.fn();
  readonly stop = vi.fn();
  onended: (() => void) | null = null;
}

class FakeGain extends FakeAudioNode {
  readonly gain = new FakeAudioParam();
}

class FakeAudioContext {
  static readonly instances: FakeAudioContext[] = [];
  state: AudioContextState = 'running';
  readonly currentTime = 1;
  readonly destination = {};
  readonly oscillators: FakeOscillator[] = [];
  readonly gains: FakeGain[] = [];
  readonly suspend = vi.fn(() => {
    this.state = 'suspended';
    return Promise.resolve();
  });
  readonly resume = vi.fn(() => {
    this.state = 'running';
    return Promise.resolve();
  });
  readonly close = vi.fn(() => Promise.resolve());

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  createOscillator(): FakeOscillator {
    const osc = new FakeOscillator();
    this.oscillators.push(osc);
    return osc;
  }

  createGain(): FakeGain {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }
}

describe('AudioEngineService', () => {
  const muted = signal(false);
  const sfxEnabled = signal(true);
  const backgroundSfxMode = signal<BackgroundAudioMode>('off');
  const tier = signal<HardwareTier>('balanced');
  const reducedMotion = signal(false);
  const isInBackground = signal(false);
  let hidden = false;

  function createService(): AudioEngineService {
    return TestBed.inject(AudioEngineService);
  }

  function lastContext(): FakeAudioContext | undefined {
    return FakeAudioContext.instances.at(-1);
  }

  beforeEach(() => {
    FakeAudioContext.instances.length = 0;
    muted.set(false);
    sfxEnabled.set(true);
    backgroundSfxMode.set('off');
    tier.set('balanced');
    reducedMotion.set(false);
    isInBackground.set(false);
    hidden = false;
    vi.stubGlobal('AudioContext', FakeAudioContext);

    TestBed.configureTestingModule({
      providers: [
        { provide: AudioStore, useValue: { muted, sfxEnabled, backgroundSfxMode } },
        { provide: QualityStore, useValue: { tier, reducedMotion } },
        { provide: WindowFocusStore, useValue: { isInBackground } },
      ],
    });
    const doc = TestBed.inject(DOCUMENT);
    vi.spyOn(doc, 'hidden', 'get').mockImplementation(() => hidden);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('plays a tone with the profile wave and reuses one AudioContext', () => {
    const service = createService();

    service.playUiTone('alert');
    service.playUiTone('click');

    expect(FakeAudioContext.instances).toHaveLength(1);
    const ctx = lastContext();
    expect(ctx?.oscillators.map((osc) => osc.type)).toEqual(['sawtooth', 'triangle']);
    expect(ctx?.oscillators[0]?.start).toHaveBeenCalledWith(1);
    expect(ctx?.gains[0]?.connect).toHaveBeenCalledWith(ctx?.destination);

    ctx?.oscillators[0]?.onended?.();
    expect(ctx?.oscillators[0]?.disconnect).toHaveBeenCalledTimes(1);
    expect(ctx?.gains[0]?.disconnect).toHaveBeenCalledTimes(1);
  });

  it('disconnects oscillator and gain when start throws', () => {
    const service = createService();
    const originalCreate = FakeAudioContext.prototype.createOscillator;
    vi.spyOn(FakeAudioContext.prototype, 'createOscillator').mockImplementation(function (
      this: FakeAudioContext,
    ) {
      const osc = originalCreate.call(this);
      osc.start.mockImplementation(() => {
        throw new Error('blocked');
      });
      return osc;
    });

    expect(() => service.playUiTone('click')).not.toThrow();
    const ctx = lastContext();
    expect(ctx?.oscillators[0]?.disconnect).toHaveBeenCalledTimes(1);
    expect(ctx?.gains[0]?.disconnect).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => void]>([
    ['muted', () => muted.set(true)],
    ['sfx disabled', () => sfxEnabled.set(false)],
    ['lite tier', () => tier.set('lite')],
    ['reduced motion', () => reducedMotion.set(true)],
    ['background with sfx off', () => isInBackground.set(true)],
  ])('stays silent when %s', (_label, arrange) => {
    arrange();
    createService().playUiTone('confirm');

    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  it('scales the peak gain by the background volume factor', () => {
    backgroundSfxMode.set('low');
    isInBackground.set(true);

    createService().playUiTone('confirm');

    const peakCall = lastContext()?.gains[0]?.gain.exponentialRampToValueAtTime.mock.calls[0];
    expect(peakCall?.[0]).toBeCloseTo(0.045 * 0.25);
  });

  it('suspends on hidden tab and resumes when visible again', () => {
    const service = createService();
    service.playUiTone('click');
    const ctx = lastContext();
    const doc = TestBed.inject(DOCUMENT);

    hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(ctx?.suspend).toHaveBeenCalledTimes(1);

    hidden = false;
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(ctx?.resume).toHaveBeenCalledTimes(1);
  });

  it('keeps running in background when background sfx is allowed', () => {
    backgroundSfxMode.set('keep');
    const service = createService();
    service.playUiTone('click');

    hidden = true;
    TestBed.inject(DOCUMENT).dispatchEvent(new Event('visibilitychange'));

    expect(lastContext()?.suspend).not.toHaveBeenCalled();
  });

  it('closes the context and stops listening on destroy', () => {
    const service = createService();
    service.playUiTone('click');
    const ctx = lastContext();

    service.ngOnDestroy();
    hidden = true;
    TestBed.inject(DOCUMENT).dispatchEvent(new Event('visibilitychange'));

    expect(ctx?.close).toHaveBeenCalledTimes(1);
    expect(ctx?.suspend).not.toHaveBeenCalled();
  });

  it('does nothing when the browser has no AudioContext', () => {
    vi.stubGlobal('AudioContext', undefined);

    expect(() => createService().playUiTone('war')).not.toThrow();
    expect(FakeAudioContext.instances).toHaveLength(0);
  });
});
