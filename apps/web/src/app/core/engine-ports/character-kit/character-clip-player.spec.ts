import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import {
  KIT_CLIP_CADENCE,
  TRIPO_OWN_RIG_CLIP_CADENCE,
  phaseMatchedProgress,
} from './character-clip-cadence';
import { blendStepFor, createClipPlayer } from './character-clip-player';

function fakeGroup(frames: number, currentFrame = 0) {
  return {
    from: 0,
    to: frames,
    speedRatio: 1,
    blendingSpeed: 0,
    start: vi.fn(),
    stop: vi.fn(),
    goToFrame: vi.fn(),
    getCurrentFrame: vi.fn(() => currentFrame),
  };
}

function clipsOf(entries: Record<string, ReturnType<typeof fakeGroup>>) {
  return new Map(Object.entries(entries)) as unknown as ReadonlyMap<string, AnimationGroup>;
}

describe('character clip cadence', () => {
  it('keeps the same foot in the air when switching between step cycles', () => {
    const { walk, run } = TRIPO_OWN_RIG_CLIP_CADENCE;
    const walkLeftUp = walk.leftLiftPhase / walk.cycles;
    expect(phaseMatchedProgress(walk, walkLeftUp, run)).toBeCloseTo(run.leftLiftPhase);
    const secondCycle = walkLeftUp + 1 / walk.cycles;
    expect(phaseMatchedProgress(walk, secondCycle, run)).toBeCloseTo(run.leftLiftPhase);
    expect(phaseMatchedProgress(run, run.leftLiftPhase, walk)).toBeCloseTo(walkLeftUp);
  });

  it('blends over the same time at any frame rate', () => {
    expect(blendStepFor(1000 / 60)).toBeCloseTo(1000 / 60 / 200);
    expect(blendStepFor(1000 / 30)).toBeCloseTo(2 * blendStepFor(1000 / 60));
    expect(blendStepFor(Number.NaN)).toBeCloseTo(blendStepFor(1000 / 60));
    expect(blendStepFor(5000)).toBe(1);
  });
});

describe('createClipPlayer', () => {
  it('starts the next step cycle at the matching phase and stops the previous clip', () => {
    const run = fakeGroup(110, 0.64 * 110);
    const sprint = fakeGroup(80);
    const play = createClipPlayer({
      clips: clipsOf({ run, sprint }),
      allowOwnFallback: false,
      cadence: KIT_CLIP_CADENCE,
      frameMs: () => 1000 / 60,
    });
    play('run', false, 1.5);
    expect(run.start).toHaveBeenCalledWith(true, 1.5);
    expect(run.goToFrame).not.toHaveBeenCalled();
    play('sprint', false);
    expect(run.stop).toHaveBeenCalledTimes(1);
    expect(sprint.blendingSpeed).toBeCloseTo(blendStepFor(1000 / 60));
    expect(sprint.goToFrame).toHaveBeenCalledWith(expect.closeTo(0.5 * 80, 3));
  });

  it('only updates the pace while the same clip keeps playing', () => {
    const idle = fakeGroup(60);
    const play = createClipPlayer({
      clips: clipsOf({ idle }),
      allowOwnFallback: true,
      cadence: TRIPO_OWN_RIG_CLIP_CADENCE,
      frameMs: () => 16,
    });
    play('jump', false);
    play('idle', true);
    expect(idle.start).toHaveBeenCalledTimes(1);
    expect(idle.speedRatio).toBeCloseTo(0.6);
    expect(idle.goToFrame).not.toHaveBeenCalled();
  });
});
