import { describe, expect, it } from 'vitest';
import { WORLD_LOAD_STAGE_LABELS } from './world-load-gate.model';
import {
  createLoadTimes,
  describeLoadTimes,
  recordStageTimes,
  restartLoadTimes,
} from './world-load-timing.model';

const DONE = { done: 1, total: 1 };
const PENDING = { done: 0, total: 1 };

describe('world load timing', () => {
  it('keeps the first time each stage is ready and lists them in the order they finished', () => {
    const times = createLoadTimes(1_000);
    recordStageTimes(times, { physics: DONE, grass: PENDING }, 1_300);
    recordStageTimes(times, { physics: DONE, grass: { done: 5, total: 5 } }, 31_400);
    recordStageTimes(times, { physics: DONE, grass: { done: 5, total: 5 } }, 40_000);
    expect(describeLoadTimes(times, WORLD_LOAD_STAGE_LABELS, 31_500)).toBe(
      'em 30,5 s: Física 0,3 s · Grama 30,4 s',
    );
  });

  it('starts over on a new hold', () => {
    const times = createLoadTimes(0);
    recordStageTimes(times, { terrain: DONE }, 500);
    restartLoadTimes(times, 10_000);
    expect(times.doneAtMs.size).toBe(0);
    expect(describeLoadTimes(times, WORLD_LOAD_STAGE_LABELS, 12_000)).toBe('em 2,0 s: ');
  });
});
