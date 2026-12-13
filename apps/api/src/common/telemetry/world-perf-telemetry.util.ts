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
    WORLD_PERF_PROFILE_IDS.map((id) => [
      id,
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
  const b = buckets[summary.profile];
  const belowTarget = isWorldPerfBelowTarget(summary.profile, summary);
  b.sessions += 1;
  if (belowTarget) b.belowTargetCount += 1;
  b.fpsAvgSum += summary.fpsAvg;
  b.p99MsSum += summary.frameTimeP99Ms;
  b.framesOver50MsTotal += summary.framesOver50Ms;
  return belowTarget;
}

export function buildWorldPerfSummary(
  buckets: WorldPerfBucketsMap,
): WorldPerfTelemetrySummary {
  let sessionsTotal = 0;
  let belowTargetTotal = 0;
  const byProfile = WORLD_PERF_PROFILE_IDS.map((profile) => {
    const b = buckets[profile];
    sessionsTotal += b.sessions;
    belowTargetTotal += b.belowTargetCount;
    const mean = (sum: number, digits: number) =>
      b.sessions > 0 ? Number((sum / b.sessions).toFixed(digits)) : 0;
    return {
      profile,
      sessions: b.sessions,
      belowTargetCount: b.belowTargetCount,
      fpsAvgMean: mean(b.fpsAvgSum, 1),
      p99MsMean: mean(b.p99MsSum, 2),
      framesOver50MsTotal: b.framesOver50MsTotal,
    };
  });
  return { sessionsTotal, belowTargetTotal, byProfile };
}
