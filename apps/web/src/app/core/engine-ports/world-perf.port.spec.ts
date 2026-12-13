import { describe, expect, it } from 'vitest';
import {
  WorldPerfFrameRing,
  detectWorldPerfBottleneck,
  measureWorldPerfSpan,
  percentileMs,
} from './world-perf.port';

describe('world-perf.port', () => {
  it('computes percentiles and identifies CPU, GPU, or OK bottlenecks', () => {
    expect(percentileMs([], 99)).toBe(0);
    expect(percentileMs([10, 12, 14, 16, 48], 95)).toBe(48);
    expect(percentileMs([8, 10, 12, 14, 16, 18, 20, 22, 24, 60], 90)).toBe(24);

    expect(detectWorldPerfBottleneck(9, 8)).toBe('OK');
    expect(detectWorldPerfBottleneck(21, 9)).toBe('CPU');
    expect(detectWorldPerfBottleneck(11, 24)).toBe('GPU');
    expect(detectWorldPerfBottleneck(25, null)).toBe('CPU');
  });

  it('tracks frame ring stats over 5s window and counts slow frames accurately', () => {
    const ring = new WorldPerfFrameRing();
    ring.push(16, 1_000);
    ring.push(18, 1_018);
    ring.push(36, 1_054);
    ring.push(64, 1_118);

    const stats = ring.stats(1_118);
    expect(stats.totalFrames).toBe(4);
    expect(stats.framesOver33Ms).toBe(2);
    expect(stats.framesOver50Ms).toBe(1);
    expect(stats.frameWorst5sMs).toBe(64);
    expect(stats.frameP99Ms).toBe(64);
    expect(stats.fpsAvg).toBeGreaterThan(25);

    const afterExpiry = ring.stats(7_000);
    expect(afterExpiry.frameWorst5sMs).toBe(0);
    expect(afterExpiry.totalFrames).toBe(4);

    ring.reset(7_000);
    expect(ring.stats(7_100).totalFrames).toBe(0);
  });

  it('measures synchronous spans and returns both value and non-negative duration', () => {
    const measured = measureWorldPerfSpan('world:test-span', () => 21 * 2);
    expect(measured.result).toBe(42);
    expect(measured.durationMs).toBeGreaterThanOrEqual(0);
  });
});
