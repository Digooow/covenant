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
  readonly isMobile: boolean;
}

const PROFILE_ROWS: readonly (readonly [
  WorldPerfProfileId,
  string,
  HardwareTier,
  number,
  number,
  number,
  boolean,
])[] = [
  ['P1', 'P1 Fraco', 'lite', 30, 45, 2, false],
  ['P2', 'P2 Intermediário', 'balanced', 60, 25, 0, false],
  ['P3', 'P3 Bom', 'ultra', 60, 20, 0, false],
  ['P4', 'P4 Topo', 'ultra', 60, 20, 0, false],
  ['M1', 'M1 Celular médio', 'balanced', 45, 40, 2, true],
];

export const WORLD_PERF_PROFILES: Readonly<Record<WorldPerfProfileId, WorldPerfProfileSpec>> =
  Object.fromEntries(
    PROFILE_ROWS.map(([id, label, expectedTier, minAvgFps, maxP99FrameMs, maxOver50, isMobile]) => [
      id,
      {
        id,
        label,
        expectedTier,
        minAvgFps,
        maxP99FrameMs,
        maxFramesOver50MsPerMin: maxOver50,
        isMobile,
      },
    ]),
  ) as Readonly<Record<WorldPerfProfileId, WorldPerfProfileSpec>>;

export const WORLD_PERF_PROFILE_IDS: readonly WorldPerfProfileId[] = PROFILE_ROWS.map((r) => r[0]);

const nonNeg = () => z.number().nonnegative();
const intCount = (max: number) => z.number().int().nonnegative().max(max);

export const WorldPerfSessionSummarySchema = z
  .object({
    route: z.string().min(1).max(120).startsWith('/'),
    tier: HardwareTierLabelSchema,
    profile: WorldPerfProfileIdSchema,
    coresBucket: WorldPerfCoresBucketSchema,
    memoryBucketGb: WorldPerfMemoryBucketSchema,
    durationSec: nonNeg().max(86_400),
    fpsAvg: nonNeg().max(500),
    frameTimeP95Ms: nonNeg().max(10_000),
    frameTimeP99Ms: nonNeg().max(10_000),
    framesOver33Ms: intCount(1_000_000),
    framesOver50Ms: intCount(1_000_000),
    longTasksCount: intCount(100_000),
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
  fpsAvgMean: nonNeg(),
  p99MsMean: nonNeg(),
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
  return cores >= 16 || memory >= 32 ? 'P4' : 'P3';
}

export function isWorldPerfBelowTarget(
  profile: WorldPerfProfileId,
  m: Pick<WorldPerfSessionSummary, 'fpsAvg' | 'frameTimeP99Ms' | 'framesOver50Ms' | 'durationSec'>,
): boolean {
  const t = WORLD_PERF_PROFILES[profile];
  const over50PerMin = m.framesOver50Ms / Math.max(m.durationSec / 60, 1 / 60);
  return (
    m.fpsAvg < t.minAvgFps ||
    m.frameTimeP99Ms > t.maxP99FrameMs ||
    over50PerMin > t.maxFramesOver50MsPerMin
  );
}
