import type { Material } from '@babylonjs/core/Materials/material';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { WorldMapLayout } from '@covenant/shared';
import { measureWorldPerfSpan } from '../../../core/engine-ports/world-perf.port';
import { type ChunkKey, chunkId, chunksAround } from './world-hex-chunk.model';
import {
  type ChunkCoverage,
  type FarImpostorBatch,
  buildFarImpostors,
  buildFarTerrainTile,
  collectFarTileOpenCells,
  farTileKeyAt,
} from './world-far-terrain.model';
import { curvatureDropAt } from './world-curvature.model';
import type { HorizonImpostorSystem } from './world-horizon-forest.view';
import { type FarTerrainLevel, worldChunkSize } from './world-view-profile.model';
import type { WorldGenPool } from './world-gen.pool';
import type { TerrainSurface } from './world-terrain-surface.model';
import { createTerrainMesh } from './world-terrain-surface.mesh';
import { type FarPrefetchHeading, FarTilePrefetchCache } from './world-far-terrain.prefetch';
import {
  DirtyFarQueue,
  type FarTileEntry,
  type ReadyFarTile,
  RetiredFarTiles,
  type UnsettledFarTile,
  diagnoseFarTiles,
  disposeFarTileMeshes,
  hasMissingFarTile,
  unsettledFarTiles,
} from './world-far-terrain.retired';

const FAR_PRIORITY_BASE = 200;

/** Um anel de tiles do terreno distante num nível de detalhe: segue o jogador e refaz tiles sujos. */
export interface FarTerrainContext {
  readonly scene: Scene;
  readonly layout: WorldMapLayout;
  readonly material: Material;
  readonly pool: WorldGenPool | null;
  readonly impostors?: HorizonImpostorSystem | null;
}

export interface FarRingDiagnostics {
  readonly meshes: number;
  readonly active: number;
  readonly ready: number;
  readonly error: string | null;
}

export class FarTerrainRing {
  private readonly tiles = new Map<string, FarTileEntry>();
  private readonly dirty = new DirtyFarQueue();
  private readonly ready: ReadyFarTile[] = [];
  private readonly prefetch = new FarTilePrefetchCache();
  /** Saíram do anel e seguem na tela até o anel de fora cobrir a área (world-far-terrain.release). */
  readonly retired = new RetiredFarTiles();
  /** Tiles que ganharam malha desde a última leitura: liberam os aposentados do anel de dentro. */
  readonly appliedKeys: ChunkKey[] = [];
  /** Entraram ao andar e sem malha ainda: o anel de fora segue desenhando a área (sem buraco). */
  private readonly notCovering = new Set<string>();
  private center: ChunkKey | null = null;
  private nextRevision = 0;
  private readonly curvaturePadM: number;

  constructor(
    private readonly context: FarTerrainContext,
    private readonly level: FarTerrainLevel,
    private readonly covered: ChunkCoverage,
    private readonly onTileChanged: (chunk: ChunkKey) => void,
    private readonly ringOrder: number,
  ) {
    const chunkSize = worldChunkSize(context.layout);
    const maxRingCornerM =
      (level.radiusTiles + 1) * level.tileChunks * Math.hypot(chunkSize.x, chunkSize.z);
    this.curvaturePadM = curvatureDropAt(maxRingCornerM);
  }

  readonly covers: ChunkCoverage = (cx, cz) => {
    if (!this.center) return false;
    const tile = farTileKeyAt(this.level, { cx, cz });
    const radius = this.level.radiusTiles;
    if (
      Math.abs(tile.cx - this.center.cx) > radius ||
      Math.abs(tile.cz - this.center.cz) > radius
    ) {
      return false;
    }
    return this.notCovering.size === 0 || !this.notCovering.has(chunkId(tile));
  };

  count(): number {
    let active = 0;
    for (const tile of this.tiles.values()) if (tile.mesh) active += 1;
    return active;
  }

  isSettled(): boolean {
    if (this.dirty.size > 0 || this.ready.length > 0) return false;
    for (const tile of this.tiles.values()) if (tile.cancelPending) return false;
    return true;
  }

  /** Checa sem alocar se existe algum ladrilho realmente sem malha (buraco visível). */
  hasMissingMesh(): boolean {
    return hasMissingFarTile(this.tiles, this.notCovering, this.dirty, this.ready);
  }

  prefetchAhead(heading: FarPrefetchHeading): void {
    if (!this.center) return;
    this.prefetch.prefetchAhead({
      pool: this.context.pool,
      layout: this.context.layout,
      level: this.level,
      center: this.center,
      heading,
      ringOrder: this.ringOrder,
      isInRing: (id) => this.tiles.has(id),
    });
  }

  /** Tiles com malha velha ou faltando: sujos, no worker ou prontos para aplicar. */
  unsettledTiles(): readonly UnsettledFarTile[] {
    const waiting = new Set<string>(this.dirty.entries());
    for (const ready of this.ready) waiting.add(ready.id);
    return unsettledFarTiles(this.tiles, waiting, this.notCovering);
  }

  /** Para o relatório: ladrilhos com malha, na lista da câmera e com shader pronto na GPU. */
  diagnose(active: ReadonlySet<AbstractMesh>): FarRingDiagnostics {
    return diagnoseFarTiles(this.tiles.values(), active);
  }

  get tileChunks(): number {
    return this.level.tileChunks;
  }

  markChunkChanged(chunk: ChunkKey): void {
    const id = chunkId(farTileKeyAt(this.level, chunk));
    const tile = this.tiles.get(id);
    if (tile) this.dirty.mark(id, tile.mesh !== null);
  }

  follow(chunk: ChunkKey): void {
    // Chamado todo quadro: compara números antes de montar chave ou string.
    const cx = Math.floor(chunk.cx / this.level.tileChunks);
    const cz = Math.floor(chunk.cz / this.level.tileChunks);
    if (this.center?.cx === cx && this.center.cz === cz) return;
    const next = farTileKeyAt(this.level, chunk);
    const moving = this.center !== null;
    this.center = next;
    const wanted = new Map(
      chunksAround(next, this.level.radiusTiles).map((key) => [chunkId(key), key]),
    );
    for (const [id, tile] of this.tiles) {
      if (wanted.has(id)) continue;
      tile.cancelPending?.();
      tile.cancelPending = null;
      this.retired.add(tile);
      this.tiles.delete(id);
      this.notCovering.delete(id);
      this.dirty.delete(id);
      this.notify(tile.key);
    }
    for (const [id, key] of wanted) {
      if (this.tiles.has(id)) continue;
      this.registerWantedTile(id, key, moving);
    }
  }

  private registerWantedTile(id: string, key: ChunkKey, moving: boolean): void {
    const rev = (this.nextRevision += 1);
    this.tiles.set(id, { key, mesh: null, impostorMesh: null, cancelPending: null, revision: rev });
    const total = this.level.cells * this.level.cells;
    const hit = this.prefetch.takeIfOpen(
      id,
      () => collectFarTileOpenCells(this.level, key, this.covered).openCount === total,
    );
    if (hit) {
      this.ready.push({ id, revision: rev, surface: hit.surface, impostors: hit.impostors });
    } else {
      this.dirty.mark(id, false);
    }
    // Andando, o anel de fora só recorta a área quando a malha nova existir (swapTileMesh).
    if (moving) this.notCovering.add(id);
    else this.notify(key);
  }

  step(budget: number): { readonly applied: number; readonly durationMs: number } {
    if (this.context.pool?.isActive()) {
      this.dispatchDirtyAsync(this.context.pool);
      return this.applyReady(budget);
    }
    return this.rebuildDirtySync(budget);
  }

  dispose(): void {
    this.prefetch.dispose();
    this.retired.release();
    for (const tile of this.tiles.values()) {
      tile.cancelPending?.();
      disposeFarTileMeshes(tile);
    }
    this.tiles.clear();
    this.notCovering.clear();
    this.dirty.clear();
    this.ready.length = 0;
  }

  private dispatchDirtyAsync(pool: WorldGenPool): void {
    if (this.dirty.size === 0) return;
    const center = this.center ?? { cx: 0, cz: 0 };
    const now = performance.now();
    for (const id of this.dirty.entries()) {
      const tile = this.tiles.get(id);
      if (!tile) {
        this.dirty.delete(id);
        continue;
      }
      if (!this.dirty.isDue(id, tile.mesh !== null, now)) continue;
      this.dirty.delete(id);
      tile.cancelPending?.();
      this.nextRevision += 1;
      tile.revision = this.nextRevision;
      const rev = tile.revision;
      const mask = collectFarTileOpenCells(this.level, tile.key, this.covered);
      if (mask.openCount === 0) {
        tile.cancelPending = null;
        this.ready.push({ id, revision: rev, surface: null });
        continue;
      }
      const dist = Math.hypot(tile.key.cx - center.cx, tile.key.cz - center.cz);
      const priority = FAR_PRIORITY_BASE + this.ringOrder * 50 + dist;
      tile.cancelPending = pool.enqueueFarTile(
        this.context.layout.mapId,
        this.level,
        tile.key,
        mask,
        priority,
        (result) => {
          const current = this.tiles.get(id);
          if (current?.revision !== rev) return;
          current.cancelPending = null;
          this.ready.push({
            id,
            revision: rev,
            surface: result.surface,
            impostors: result.impostors,
          });
        },
        (reason) => {
          // Mantém a malha anterior; a próxima mudança do ladrilho pede de novo.
          const current = this.tiles.get(id);
          if (current?.revision === rev) current.cancelPending = null;
          console.warn(`[WorldFarTerrain] Ladrilho distante ${id} não gerou (${reason}).`);
        },
      );
    }
  }

  private applyReady(budget: number): { readonly applied: number; readonly durationMs: number } {
    if (this.ready.length === 0 || budget <= 0) return { applied: 0, durationMs: 0 };
    let applied = 0;
    const { durationMs } = measureWorldPerfSpan('world:far-tile-build', () => {
      while (applied < budget && this.ready.length > 0) {
        const next = this.ready.shift();
        if (!next) break;
        const tile = this.tiles.get(next.id);
        if (tile?.revision !== next.revision) continue;
        this.swapTileMesh(tile, next.id, next.surface, next.impostors);
        applied += 1;
      }
    });
    return { applied, durationMs };
  }

  private rebuildDirtySync(budget: number): {
    readonly applied: number;
    readonly durationMs: number;
  } {
    if (this.dirty.size === 0 || budget <= 0) return { applied: 0, durationMs: 0 };
    let applied = 0;
    const { context, level, covered } = this;
    const { durationMs } = measureWorldPerfSpan('world:far-tile-build', () => {
      for (const id of this.dirty.entries()) {
        if (applied >= budget) break;
        this.dirty.delete(id);
        const tile = this.tiles.get(id);
        if (!tile) continue;
        const mask = collectFarTileOpenCells(level, tile.key, covered);
        const surface = buildFarTerrainTile(context.layout, level, tile.key, covered);
        const impostors = surface
          ? buildFarImpostors(context.layout, level, tile.key, mask.openMask, surface.positions)
          : null;
        this.swapTileMesh(tile, id, surface, impostors);
        applied += 1;
      }
    });
    return { applied, durationMs };
  }

  private swapTileMesh(
    tile: FarTileEntry,
    id: string,
    surface: TerrainSurface | null,
    impostors?: FarImpostorBatch | null,
  ): void {
    const previous = tile.mesh;
    const { scene, material } = this.context;
    const name = `world-far-${this.level.tileChunks}-${id}`;
    tile.mesh = surface
      ? createTerrainMesh(scene, name, surface, material, this.curvaturePadM)
      : null;
    previous?.dispose();
    if (tile.mesh) this.appliedKeys.push(tile.key);
    if (this.notCovering.delete(id)) this.notify(tile.key);
    if (this.context.impostors) {
      tile.impostorMesh = this.context.impostors.sync(
        tile.impostorMesh,
        id,
        impostors,
        this.curvaturePadM,
      );
    }
  }

  private notify(tile: ChunkKey): void {
    const span = this.level.tileChunks;
    this.onTileChanged({ cx: tile.cx * span, cz: tile.cz * span });
  }
}
