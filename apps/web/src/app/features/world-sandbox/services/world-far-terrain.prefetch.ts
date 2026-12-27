import type { WorldMapLayout } from '@covenant/shared';
import type { FarImpostorBatch } from './world-far-terrain.model';
import type { WorldGenPool } from './world-gen.pool';
import { type ChunkKey, chunkId, chunksAround } from './world-hex-chunk.model';
import type { TerrainSurface } from './world-terrain-surface.model';
import type { FarTerrainLevel } from './world-view-profile.model';

export interface FarPrefetchHeading {
  readonly headingX: number;
  readonly headingZ: number;
  readonly fastFlight?: boolean;
}

export interface PrefetchedFarTile {
  readonly surface: TerrainSurface | null;
  readonly impostors?: FarImpostorBatch | null;
}

export interface FarTilePrefetchParams {
  readonly pool: WorldGenPool | null;
  readonly layout: WorldMapLayout;
  readonly level: FarTerrainLevel;
  readonly center: ChunkKey;
  readonly heading: FarPrefetchHeading;
  readonly ringOrder: number;
  readonly isInRing: (id: string) => boolean;
}

export const FAR_PREFETCH = {
  PRIORITY_BASE: 2_500,
  PRIORITY_RING_STEP: 50,
  MAX_TILE_CHUNKS: 48,
  MAX_CACHED_PER_RING: 24,
  MAX_PENDING_PER_RING: 8,
  KEEP_MARGIN_TILES: 3,
} as const;

const MIN_HEADING_LENGTH = 0.1;
const AXIS_STEP_THRESHOLD = 0.3;

interface PendingFarPrefetch {
  readonly key: ChunkKey;
  readonly cancel: () => void;
}

function resolveHeadingStep(heading: FarPrefetchHeading): {
  readonly stepX: number;
  readonly stepZ: number;
} {
  let stepX = Math.abs(heading.headingX) >= AXIS_STEP_THRESHOLD ? Math.sign(heading.headingX) : 0;
  let stepZ = Math.abs(heading.headingZ) >= AXIS_STEP_THRESHOLD ? Math.sign(heading.headingZ) : 0;
  if (stepX === 0 && stepZ === 0) {
    if (Math.abs(heading.headingX) >= Math.abs(heading.headingZ)) {
      stepX = Math.sign(heading.headingX);
    } else {
      stepZ = Math.sign(heading.headingZ);
    }
  }
  return { stepX, stepZ };
}

function isOutsideKeepRadius(center: ChunkKey, key: ChunkKey, limit: number): boolean {
  return Math.max(Math.abs(key.cx - center.cx), Math.abs(key.cz - center.cz)) > limit;
}

/**
 * Cache preditivo de ladrilhos do terreno distante totalmente abertos: gera em segundo plano
 * os próximos ladrilhos à frente do rumo do jogador para evitar buracos ou espera ao cruzar
 * fronteiras de anel durante o voo.
 */
export class FarTilePrefetchCache {
  private readonly pending = new Map<string, PendingFarPrefetch>();
  private readonly cached = new Map<
    string,
    { readonly key: ChunkKey; readonly data: PrefetchedFarTile }
  >();
  private lastSignature = '';

  get pendingCount(): number {
    return this.pending.size;
  }

  get cachedCount(): number {
    return this.cached.size;
  }

  take(id: string): PrefetchedFarTile | undefined {
    const entry = this.cached.get(id);
    if (!entry) return undefined;
    this.cached.delete(id);
    return entry.data;
  }

  promote(id: string): void {
    const entry = this.pending.get(id);
    if (!entry) return;
    entry.cancel();
    this.pending.delete(id);
  }

  /** Promove/consome o tile pré-carregado apenas se a máscara atual seguir 100% aberta. */
  takeIfOpen(id: string, isFullyOpen: () => boolean): PrefetchedFarTile | undefined {
    this.promote(id);
    const data = this.take(id);
    return data !== undefined && isFullyOpen() ? data : undefined;
  }

  prefetchAhead(params: FarTilePrefetchParams): void {
    const { pool, level, center, heading } = params;
    if (!pool?.isActive() || level.tileChunks > FAR_PREFETCH.MAX_TILE_CHUNKS) return;
    if (Math.hypot(heading.headingX, heading.headingZ) < MIN_HEADING_LENGTH) return;
    const { stepX, stepZ } = resolveHeadingStep(heading);
    const lookAheadSteps = heading.fastFlight && level.tileChunks <= 4 ? 2 : 1;
    const signature = `${center.cx}:${center.cz}:${stepX}:${stepZ}:${lookAheadSteps}`;
    if (signature === this.lastSignature) return;
    this.lastSignature = signature;
    this.pruneOutside(center, level.radiusTiles + FAR_PREFETCH.KEEP_MARGIN_TILES);
    for (let step = 1; step <= lookAheadSteps; step += 1) {
      if (this.pending.size >= FAR_PREFETCH.MAX_PENDING_PER_RING) return;
      this.enqueueAheadRing(params, { cx: center.cx + stepX * step, cz: center.cz + stepZ * step });
    }
  }

  private enqueueAheadRing(params: FarTilePrefetchParams, ahead: ChunkKey): void {
    const { pool, layout, level, center, ringOrder, isInRing } = params;
    if (!pool) return;
    const totalCells = level.cells * level.cells;
    for (const key of chunksAround(ahead, level.radiusTiles)) {
      if (this.pending.size >= FAR_PREFETCH.MAX_PENDING_PER_RING) return;
      const id = chunkId(key);
      if (isInRing(id) || this.pending.has(id) || this.cached.has(id)) continue;
      const openMask = new Uint8Array(totalCells).fill(1);
      const dist = Math.hypot(key.cx - center.cx, key.cz - center.cz);
      const priority =
        FAR_PREFETCH.PRIORITY_BASE + ringOrder * FAR_PREFETCH.PRIORITY_RING_STEP + dist;
      const cancel = pool.enqueueFarTile(
        layout.mapId,
        level,
        key,
        { openMask, openCount: totalCells },
        priority,
        (result) =>
          this.storeReady(id, key, { surface: result.surface, impostors: result.impostors }),
        () => {
          this.pending.delete(id);
        },
      );
      this.pending.set(id, { key, cancel });
    }
  }

  dispose(): void {
    for (const entry of this.pending.values()) entry.cancel();
    this.pending.clear();
    this.cached.clear();
    this.lastSignature = '';
  }

  private pruneOutside(center: ChunkKey, limit: number): void {
    for (const [id, entry] of this.pending) {
      if (!isOutsideKeepRadius(center, entry.key, limit)) continue;
      entry.cancel();
      this.pending.delete(id);
    }
    for (const [id, entry] of this.cached) {
      if (isOutsideKeepRadius(center, entry.key, limit)) this.cached.delete(id);
    }
  }

  private storeReady(id: string, key: ChunkKey, data: PrefetchedFarTile): void {
    this.pending.delete(id);
    this.cached.delete(id);
    this.cached.set(id, { key, data });
    for (const oldest of this.cached.keys()) {
      if (this.cached.size <= FAR_PREFETCH.MAX_CACHED_PER_RING) break;
      this.cached.delete(oldest);
    }
  }
}
