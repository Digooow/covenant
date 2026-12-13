import { describe, expect, it } from 'vitest';
import {
  WORLD_PERF_PROFILES,
  WORLD_PERF_PROFILE_IDS,
  WorldPerfSessionSummarySchema,
  bucketDeviceMemoryGb,
  bucketHardwareCores,
  classifyWorldPerfProfile,
  isWorldPerfBelowTarget,
} from './world-perf.schemas';

describe('world-perf.schemas', () => {
  it('defines all 5 hardware benchmark profiles with ordered targets', () => {
    expect(WORLD_PERF_PROFILE_IDS).toEqual(['P1', 'P2', 'P3', 'P4', 'M1']);
    expect(WORLD_PERF_PROFILES.P1.expectedTier).toBe('lite');
    expect(WORLD_PERF_PROFILES.P2.expectedTier).toBe('balanced');
    expect(WORLD_PERF_PROFILES.P4.expectedTier).toBe('ultra');
    expect(WORLD_PERF_PROFILES.M1.isMobile).toBe(true);
  });

  it('buckets hardware capabilities without PII and classifies P1..P4/M1 profiles', () => {
    expect(bucketHardwareCores(null)).toBe('unknown');
    expect(bucketHardwareCores(2)).toBe('<=2');
    expect(bucketHardwareCores(4)).toBe('4');
    expect(bucketHardwareCores(8)).toBe('6-8');
    expect(bucketHardwareCores(16)).toBe('>=12');

    expect(bucketDeviceMemoryGb(undefined)).toBe('unknown');
    expect(bucketDeviceMemoryGb(4)).toBe('<=4');
    expect(bucketDeviceMemoryGb(8)).toBe('8');
    expect(bucketDeviceMemoryGb(16)).toBe('16');
    expect(bucketDeviceMemoryGb(32)).toBe('>=32');

    expect(classifyWorldPerfProfile({ cores: 8, memoryGb: 4, coarsePointer: true })).toBe('M1');
    expect(classifyWorldPerfProfile({ cores: 4, memoryGb: 4, coarsePointer: false })).toBe('P1');
    expect(classifyWorldPerfProfile({ cores: 8, memoryGb: 8, coarsePointer: false })).toBe('P2');
    expect(classifyWorldPerfProfile({ cores: 12, memoryGb: 16, coarsePointer: false })).toBe('P3');
    expect(classifyWorldPerfProfile({ cores: 16, memoryGb: 32, coarsePointer: false })).toBe('P4');
  });

  it('validates session summaries strictly and evaluates profile targets', () => {
    const parsed = WorldPerfSessionSummarySchema.parse({
      route: '/mundo/explorar',
      tier: 'BALANCED',
      profile: 'P2',
      coresBucket: '4',
      memoryBucketGb: '8',
      durationSec: 60,
      fpsAvg: 60,
      frameTimeP95Ms: 18,
      frameTimeP99Ms: 22,
      framesOver33Ms: 0,
      framesOver50Ms: 0,
      longTasksCount: 0,
    });
    expect(isWorldPerfBelowTarget('P2', parsed)).toBe(false);
    expect(
      isWorldPerfBelowTarget('P2', {
        ...parsed,
        fpsAvg: 48,
      }),
    ).toBe(true);
    expect(
      isWorldPerfBelowTarget('P1', {
        ...parsed,
        fpsAvg: 34,
        frameTimeP99Ms: 42,
        framesOver50Ms: 2,
      }),
    ).toBe(false);
    expect(
      isWorldPerfBelowTarget('P1', {
        ...parsed,
        fpsAvg: 34,
        frameTimeP99Ms: 42,
        framesOver50Ms: 4,
      }),
    ).toBe(true);
  });
});
