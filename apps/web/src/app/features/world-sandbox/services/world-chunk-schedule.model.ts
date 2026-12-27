import type { ChunkKey } from './world-hex-chunk.model';

export interface StreamerPerfCounters {
  chunkBuildsTotal: number;
  lastChunkMs: number;
  maxChunkMs: number;
  lastColliderMs: number;
}

export interface StreamerHeading {
  lastX: number;
  lastZ: number;
  headingX: number;
  headingZ: number;
}

export function isNearActive(center: ChunkKey, key: ChunkKey, activeRadiusChunks: number): boolean {
  return Math.max(Math.abs(key.cx - center.cx), Math.abs(key.cz - center.cz)) <= activeRadiusChunks;
}

export function isFarFrom(center: ChunkKey, key: ChunkKey, limitChunks: number): boolean {
  return Math.max(Math.abs(key.cx - center.cx), Math.abs(key.cz - center.cz)) > limitChunks;
}

export function recordChunkBuild(
  perf: StreamerPerfCounters,
  totalMs: number,
  colliderMs: number,
): void {
  perf.chunkBuildsTotal += 1;
  perf.lastChunkMs = totalMs;
  if (totalMs > perf.maxChunkMs) perf.maxChunkMs = totalMs;
  if (colliderMs > 0) perf.lastColliderMs = colliderMs;
}

export function chunkPriority(
  center: ChunkKey,
  key: ChunkKey,
  heading: { readonly x: number; readonly z: number },
): number {
  const dx = key.cx - center.cx;
  const dz = key.cz - center.cz;
  const dist = Math.hypot(dx, dz);
  if (dist === 0) return 0;
  const align = (dx * heading.x + dz * heading.z) / dist;
  return dist - align * 0.45;
}

export function updateHeading(state: StreamerHeading, x: number, z: number): void {
  const dx = x - state.lastX;
  const dz = z - state.lastZ;
  const len = Math.hypot(dx, dz);
  if (len > 0.05) {
    state.headingX = dx / len;
    state.headingZ = dz / len;
    state.lastX = x;
    state.lastZ = z;
  }
}

/** Libera para novo pedido os pedaços cuja espera após falha acabou; diz se liberou algum. */
export function releaseDueRetries(
  failedRetryAt: Map<string, number>,
  now = performance.now(),
): boolean {
  if (failedRetryAt.size === 0) return false;
  let released = false;
  for (const [id, retryAt] of failedRetryAt) {
    if (now < retryAt) continue;
    failedRetryAt.delete(id);
    released = true;
  }
  return released;
}

const WORKER_LIMITS = {
  ECONOMY: 3,
  PREFETCH: 4,
  BURST: 8,
  URGENT_BURST_PENDING: 6,
  PRESSURE_SERIOUS: 3,
  PRESSURE_CRITICAL: 2,
} as const;

/** Calcula o teto dinâmico de workers considerando warmup, voo rápido, backlog e pressão de CPU. */
export function resolveWorkerConcurrencyLimit(params: {
  readonly isWarmup: boolean;
  readonly fastFlight: boolean;
  readonly pendingUrgent: number;
  readonly hasBacklog: boolean;
  readonly pressure: string;
}): number {
  const burst =
    params.isWarmup ||
    params.fastFlight ||
    params.pendingUrgent > WORKER_LIMITS.URGENT_BURST_PENDING;
  let raw: number = WORKER_LIMITS.ECONOMY;
  if (burst) raw = WORKER_LIMITS.BURST;
  else if (params.hasBacklog) raw = WORKER_LIMITS.PREFETCH;
  if (params.isWarmup) return raw;
  if (params.pressure === 'critical') return Math.min(raw, WORKER_LIMITS.PRESSURE_CRITICAL);
  if (params.pressure === 'serious') return Math.min(raw, WORKER_LIMITS.PRESSURE_SERIOUS);
  return raw;
}
