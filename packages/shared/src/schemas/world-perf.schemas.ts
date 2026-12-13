import * as z from 'zod';
import type { HardwareProfile } from './environment.schemas';
import { HardwareTierLabelSchema } from './telemetry.schemas';

type HardwareTier = HardwareProfile['tier'];

export const WorldPerfProfileIdSchema = z.enum(['P1', 'P2', 'P3', 'P4', 'M1']);
export type WorldPerfProfileId = z.infer<typeof WorldPerfProfileIdSchema>;

export const WorldPerfCoresBucketSchema = z.enum(['<=2', '4', '6-8', '>=12', 'unknown']);
export type WorldPerfCoresBucket = z.infer<typeof WorldPerfCoresBucketSchema>;

export const WorldPerfMemoryBucketSchema = z.enum(['<=4', '8', '16', '>=32', 'unknown']);
export type WorldPerfMemoryBucket = z.infer<typeof WorldPerfMemoryBucketSchema>;

export interface WorldPerfProfileSpec {
  readonly id: WorldPerfProfileId;
  readonly label: string;
  readonly expectedTier: HardwareTier;
  readonly minAvgFps: number;
  readonly maxP99FrameMs: number;
  readonly maxFramesOver50MsPerMin: number;
  readonly maxLongTasksPerMin: number;
  readonly maxChunkBuildMs: number;
  readonly maxMemoryMb: number;
  readonly minHeadroomPct: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly cpuThrottleRate: number;
  readonly isMobile: boolean;
}

type ProfileTuple = readonly [
  WorldPerfProfileId,
  string,
  HardwareTier,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  boolean,
];

const PROFILE_TUPLES: readonly ProfileTuple[] = [
  ['P1', 'P1 Fraco', 'lite', 30, 45, 2, 1, 3, 1024, 25, 1366, 768, 4, false],
  ['P2', 'P2 Intermediário', 'balanced', 60, 25, 0, 0, 2, 1536, 40, 1920, 1080, 2, false],
  ['P3', 'P3 Bom', 'ultra', 60, 20, 0, 0, 2, 2048, 50, 1920, 1080, 1, false],
  ['P4', 'P4 Topo', 'ultra', 60, 20, 0, 0, 2, 2048, 50, 2560, 1440, 1, false],
  ['M1', 'M1 Celular médio', 'balanced', 45, 40, 2, 1, 3, 800, 30, 390, 844, 3, true],
];

export const WORLD_PERF_PROFILES: Readonly<Record<WorldPerfProfileId, WorldPerfProfileSpec>> =
  Object.fromEntries(
    PROFILE_TUPLES.map(
      ([
        id,
        label,
        expectedTier,
        minAvgFps,
        maxP99FrameMs,
        maxFramesOver50MsPerMin,
        maxLongTasksPerMin,
        maxChunkBuildMs,
        maxMemoryMb,
        minHeadroomPct,
        viewportWidth,
        viewportHeight,
        cpuThrottleRate,
        isMobile,
      ]) => [
        id,
        {
          id,
          label,
          expectedTier,
          minAvgFps,
          maxP99FrameMs,
          maxFramesOver50MsPerMin,
          maxLongTasksPerMin,
          maxChunkBuildMs,
          maxMemoryMb,
          minHeadroomPct,
          viewportWidth,
          viewportHeight,
          cpuThrottleRate,
          isMobile,
        },
      ],
    ),
  ) as Readonly<Record<WorldPerfProfileId, WorldPerfProfileSpec>>;

export const WORLD_PERF_PROFILE_IDS: readonly WorldPerfProfileId[] = PROFILE_TUPLES.map(
  (tuple) => tuple[0],
);

export const WorldPerfSessionSummarySchema = z
  .object({
    route: z.string().min(1).max(120).startsWith('/'),
    tier: HardwareTierLabelSchema,
    profile: WorldPerfProfileIdSchema,
    coresBucket: WorldPerfCoresBucketSchema,
    memoryBucketGb: WorldPerfMemoryBucketSchema,
    durationSec: z.number().nonnegative().max(86_400),
    fpsAvg: z.number().nonnegative().max(500),
    frameTimeP95Ms: z.number().nonnegative().max(10_000),
    frameTimeP99Ms: z.number().nonnegative().max(10_000),
    framesOver33Ms: z.number().int().nonnegative().max(1_000_000),
    framesOver50Ms: z.number().int().nonnegative().max(1_000_000),
    longTasksCount: z.number().int().nonnegative().max(100_000),
    traceId: z
      .string()
      .regex(/^[0-9a-f]{32}$/)
      .optional(),
  })
  .strict();

export type WorldPerfSessionSummary = z.infer<typeof WorldPerfSessionSummarySchema>;

export const WorldPerfProfileAggregateSchema = z.object({
  profile: WorldPerfProfileIdSchema,
  sessions: z.number().int().nonnegative(),
  belowTargetCount: z.number().int().nonnegative(),
  fpsAvgMean: z.number().nonnegative(),
  p99MsMean: z.number().nonnegative(),
  framesOver50MsTotal: z.number().int().nonnegative(),
});

export type WorldPerfProfileAggregate = z.infer<typeof WorldPerfProfileAggregateSchema>;

export const WorldPerfTelemetrySummarySchema = z.object({
  sessionsTotal: z.number().int().nonnegative(),
  belowTargetTotal: z.number().int().nonnegative(),
  byProfile: z.array(WorldPerfProfileAggregateSchema),
});

export type WorldPerfTelemetrySummary = z.infer<typeof WorldPerfTelemetrySummarySchema>;

export function bucketHardwareCores(cores: number | null | undefined): WorldPerfCoresBucket {
  if (!cores || !Number.isFinite(cores) || cores <= 0) return 'unknown';
  if (cores <= 4) return cores <= 2 ? '<=2' : '4';
  return cores < 12 ? '6-8' : '>=12';
}

export function bucketDeviceMemoryGb(memoryGb: number | null | undefined): WorldPerfMemoryBucket {
  if (!memoryGb || !Number.isFinite(memoryGb) || memoryGb <= 0) return 'unknown';
  if (memoryGb <= 4) return '<=4';
  if (memoryGb <= 8) return '8';
  return memoryGb < 32 ? '16' : '>=32';
}

export function classifyWorldPerfProfile(params: {
  readonly cores: number | null;
  readonly memoryGb: number | null;
  readonly coarsePointer: boolean;
}): WorldPerfProfileId {
  if (params.coarsePointer) return 'M1';
  const cores = params.cores ?? 4;
  const memory = params.memoryGb ?? 8;
  if (cores <= 4 && memory <= 4) return 'P1';
  if (cores <= 8 && memory <= 8) return 'P2';
  if (cores >= 16 || memory >= 32) return 'P4';
  return 'P3';
}

export function isWorldPerfBelowTarget(
  profile: WorldPerfProfileId,
  metrics: {
    readonly fpsAvg: number;
    readonly frameTimeP99Ms: number;
    readonly framesOver50Ms: number;
    readonly durationSec: number;
  },
): boolean {
  const target = WORLD_PERF_PROFILES[profile];
  const minutes = Math.max(metrics.durationSec / 60, 1 / 60);
  const over50PerMin = metrics.framesOver50Ms / minutes;
  return (
    metrics.fpsAvg < target.minAvgFps ||
    metrics.frameTimeP99Ms > target.maxP99FrameMs ||
    over50PerMin > target.maxFramesOver50MsPerMin
  );
}
