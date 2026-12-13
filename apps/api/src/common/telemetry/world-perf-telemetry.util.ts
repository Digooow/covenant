import {
  WORLD_PERF_PROFILE_IDS,
  type WorldPerfProfileId,
  type WorldPerfSessionSummary,
  type WorldPerfTelemetrySummary,
  isWorldPerfBelowTarget,
} from '@covenant/shared';

export interface WorldPerfBucketState {
  sessions: number;
  belowTargetCount: number;
  fpsAvgSum: number;
  p99MsSum: number;
  framesOver50MsTotal: number;
}

export type WorldPerfBucketsMap = Record<
  WorldPerfProfileId,
  WorldPerfBucketState
>;

export function createWorldPerfBuckets(): WorldPerfBucketsMap {
  return Object.fromEntries(
    WORLD_PERF_PROFILE_IDS.map((profile) => [
      profile,
      {
        sessions: 0,
        belowTargetCount: 0,
        fpsAvgSum: 0,
        p99MsSum: 0,
        framesOver50MsTotal: 0,
      },
    ]),
  ) as WorldPerfBucketsMap;
}

export function accumulateWorldPerfSession(
  buckets: WorldPerfBucketsMap,
  summary: WorldPerfSessionSummary,
): boolean {
  const bucket = buckets[summary.profile];
  const belowTarget = isWorldPerfBelowTarget(summary.profile, summary);
  bucket.sessions += 1;
  if (belowTarget) bucket.belowTargetCount += 1;
  bucket.fpsAvgSum += summary.fpsAvg;
  bucket.p99MsSum += summary.frameTimeP99Ms;
  bucket.framesOver50MsTotal += summary.framesOver50Ms;
  return belowTarget;
}

export function buildWorldPerfSummary(
  buckets: WorldPerfBucketsMap,
): WorldPerfTelemetrySummary {
  let sessionsTotal = 0;
  let belowTargetTotal = 0;
  const byProfile = WORLD_PERF_PROFILE_IDS.map((profile) => {
    const bucket = buckets[profile];
    sessionsTotal += bucket.sessions;
    belowTargetTotal += bucket.belowTargetCount;
    const mean = (sum: number, digits: number) =>
      bucket.sessions > 0 ? Number((sum / bucket.sessions).toFixed(digits)) : 0;
    return {
      profile,
      sessions: bucket.sessions,
      belowTargetCount: bucket.belowTargetCount,
      fpsAvgMean: mean(bucket.fpsAvgSum, 1),
      p99MsMean: mean(bucket.p99MsSum, 2),
      framesOver50MsTotal: bucket.framesOver50MsTotal,
    };
  });
  return { sessionsTotal, belowTargetTotal, byProfile };
}
