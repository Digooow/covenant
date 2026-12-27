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
