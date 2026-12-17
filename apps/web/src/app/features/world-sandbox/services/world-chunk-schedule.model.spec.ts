import {
  type StreamerHeading,
  type StreamerPerfCounters,
  chunkPriority,
  isFarFrom,
  isNearActive,
  recordChunkBuild,
  updateHeading,
} from './world-chunk-schedule.model';

const center = { cx: 0, cz: 0 };

describe('world chunk schedule', () => {
  it('counts a chunk as near inside the active square', () => {
    expect(isNearActive(center, { cx: 2, cz: -2 }, 2)).toBe(true);
    expect(isNearActive(center, { cx: 3, cz: 0 }, 2)).toBe(false);
  });

  it('counts a chunk as far only past the limit', () => {
    expect(isFarFrom(center, { cx: 0, cz: 4 }, 4)).toBe(false);
    expect(isFarFrom(center, { cx: -5, cz: 0 }, 4)).toBe(true);
  });

  it('records the latest, slowest and collider build times', () => {
    const perf: StreamerPerfCounters = {
      chunkBuildsTotal: 0,
      lastChunkMs: 0,
      maxChunkMs: 0,
      lastColliderMs: 0,
    };
    recordChunkBuild(perf, 12, 3);
    recordChunkBuild(perf, 5, 0);
    expect(perf).toEqual({
      chunkBuildsTotal: 2,
      lastChunkMs: 5,
      maxChunkMs: 12,
      lastColliderMs: 3,
    });
  });

  it('builds the center chunk first and favors chunks ahead', () => {
    const heading = { x: 1, z: 0 };
    expect(chunkPriority(center, center, heading)).toBe(0);
    const ahead = chunkPriority(center, { cx: 1, cz: 0 }, heading);
    const behind = chunkPriority(center, { cx: -1, cz: 0 }, heading);
    expect(ahead).toBeLessThan(behind);
  });

  it('turns the heading only after a real move', () => {
    const state: StreamerHeading = { lastX: 0, lastZ: 0, headingX: 1, headingZ: 0 };
    updateHeading(state, 0.01, 0.01);
    expect(state).toEqual({ lastX: 0, lastZ: 0, headingX: 1, headingZ: 0 });
    updateHeading(state, 0, 3);
    expect(state.headingX).toBeCloseTo(0);
    expect(state.headingZ).toBeCloseTo(1);
    expect(state.lastZ).toBe(3);
  });
});
