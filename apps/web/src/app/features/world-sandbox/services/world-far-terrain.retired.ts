import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { ChunkKey } from './world-hex-chunk.model';
import type { FarImpostorBatch } from './world-far-terrain.model';
import type { TerrainSurface } from './world-terrain-surface.model';

/**
 * Tiles que saíram do anel e ainda ficam na tela, no máximo (os mais antigos saem primeiro). Eram 96
 * por anel e só saíam quando o anel de fora inteiro assentava, o que voando nunca acontece: no teste
 * local do Rodrigo (2026-12-25) ficaram ~320 malhas a mais desenhadas por cima do anel de fora e a
 * GPU foi a 74 ms.
 */
const MAX_RETIRED_TILES = 24;
/** Depois disso o tile de fora já chegou do worker (~0,5 s) com folga. */
const RETIRED_MAX_AGE_MS = 3000;

export interface FarTileMeshes {
  readonly mesh: Mesh | null;
  readonly impostorMesh: Mesh | null;
}

export interface FarTileEntry {
  readonly key: ChunkKey;
  mesh: Mesh | null;
  impostorMesh: Mesh | null;
  cancelPending: (() => void) | null;
  revision: number;
}

export interface ReadyFarTile {
  readonly id: string;
  readonly revision: number;
  readonly surface: TerrainSurface | null;
  readonly impostors?: FarImpostorBatch | null;
}

export interface RetiredFarTile extends FarTileMeshes {
  readonly key: ChunkKey;
}

interface RetiredEntry {
  readonly tile: RetiredFarTile;
  readonly atMs: number;
}

/** O tile (em pedaços de `ownChunks`) fica dentro do tile de fora (em pedaços de `outerChunks`)? */
function insideOuterTile(
  key: ChunkKey,
  ownChunks: number,
  outer: ChunkKey,
  outerChunks: number,
): boolean {
  return (
    Math.floor((key.cx * ownChunks) / outerChunks) === outer.cx &&
    Math.floor((key.cz * ownChunks) / outerChunks) === outer.cz
  );
}

export function disposeFarTileMeshes(tile: FarTileMeshes): void {
  tile.mesh?.dispose();
  tile.impostorMesh?.dispose();
}

/**
 * Tiles que saíram do anel ao andar: continuam desenhados até o anel de fora
 * refazer a mesma área. Descartar na hora abria um buraco no horizonte até o
 * tile grande de fora chegar do worker (~0,5 s), e a tela de carregamento abria.
 */
export class RetiredFarTiles {
  private entries: RetiredEntry[] = [];

  constructor(private readonly now: () => number = () => performance.now()) {}

  get size(): number {
    return this.entries.length;
  }

  add(tile: RetiredFarTile): void {
    this.entries.push({ tile, atMs: this.now() });
    while (this.entries.length > MAX_RETIRED_TILES) {
      const oldest = this.entries.shift();
      if (oldest) disposeFarTileMeshes(oldest.tile);
    }
  }

  /** O tile de fora que cobre a área ganhou malha nova: os que estavam dentro dele saem. */
  releaseWithin(outer: ChunkKey, outerChunks: number, ownChunks: number): void {
    this.releaseWhere(({ tile }) => insideOuterTile(tile.key, ownChunks, outer, outerChunks));
  }

  /** Descarta os que já passaram do tempo de espera pelo anel de fora. */
  releaseExpired(): void {
    if (this.entries.length === 0) return;
    const limit = this.now() - RETIRED_MAX_AGE_MS;
    this.releaseWhere((entry) => entry.atMs <= limit);
  }

  /** Descarta todos (o anel de fora já cobre a área deles). */
  release(): void {
    this.releaseWhere(() => true);
  }

  private releaseWhere(test: (entry: RetiredEntry) => boolean): void {
    if (this.entries.length === 0) return;
    const kept: RetiredEntry[] = [];
    for (const entry of this.entries) {
      if (test(entry)) disposeFarTileMeshes(entry.tile);
      else kept.push(entry);
    }
    this.entries = kept;
  }
}

export interface FarTilesDiagnostics {
  readonly meshes: number;
  readonly active: number;
  readonly ready: number;
  readonly error: string | null;
}

/** Para o relatório: ladrilhos com malha, na lista da câmera e com shader pronto na GPU. */
export function diagnoseFarTiles(
  tiles: Iterable<FarTileMeshes>,
  active: ReadonlySet<AbstractMesh>,
): FarTilesDiagnostics {
  const result = { meshes: 0, active: 0, ready: 0, error: null as string | null };
  for (const tile of tiles) {
    const mesh = tile.mesh;
    if (!mesh) continue;
    result.meshes += 1;
    if (active.has(mesh)) result.active += 1;
    const effect = mesh.subMeshes[0]?.effect;
    if (effect?.isReady()) result.ready += 1;
    const error = effect?.getCompilationError();
    if (error && !result.error) result.error = error;
  }
  return result;
}

export interface UnsettledFarTile {
  readonly key: ChunkKey;
  readonly hasMesh: boolean;
}

/** Tiles com malha velha ou faltando: sujos, no worker ou prontos para aplicar. */
export function unsettledFarTiles(
  tiles: ReadonlyMap<
    string,
    FarTileMeshes & { readonly key: ChunkKey; readonly cancelPending: unknown }
  >,
  waiting: ReadonlySet<string>,
  notCovering: ReadonlySet<string>,
): UnsettledFarTile[] {
  const result: UnsettledFarTile[] = [];
  for (const [id, tile] of tiles) {
    // Sem malha mas com o anel de fora ainda desenhando a área: não é buraco.
    if (waiting.has(id) || tile.cancelPending)
      result.push({ key: tile.key, hasMesh: !!tile.mesh || notCovering.has(id) });
  }
  return result;
}

const MASK_COALESCE_MS = 140;

/** Fila de ladrilhos sujos com coalescência para tiles que já têm malha cobrindo o chão. */
export class DirtyFarQueue {
  private readonly dirty = new Set<string>();
  private readonly readyAt = new Map<string, number>();

  get size(): number {
    return this.dirty.size;
  }

  mark(id: string, hasMesh: boolean): void {
    this.dirty.add(id);
    if (!hasMesh) {
      this.readyAt.delete(id);
      return;
    }
    if (!this.readyAt.has(id)) this.readyAt.set(id, performance.now() + MASK_COALESCE_MS);
  }

  delete(id: string): void {
    this.dirty.delete(id);
    this.readyAt.delete(id);
  }

  has(id: string): boolean {
    return this.dirty.has(id);
  }

  clear(): void {
    this.dirty.clear();
    this.readyAt.clear();
  }

  entries(): Iterable<string> {
    return this.dirty;
  }

  isDue(id: string, hasMesh: boolean, nowMs: number): boolean {
    return !hasMesh || (this.readyAt.get(id) ?? 0) <= nowMs;
  }
}

/** Checa sem alocar se algum ladrilho visível está realmente sem malha (buraco no chão). */
export function hasMissingFarTile(
  tiles: ReadonlyMap<string, FarTileEntry>,
  notCovering: ReadonlySet<string>,
  dirty: DirtyFarQueue,
  ready: readonly ReadyFarTile[],
): boolean {
  for (const [id, tile] of tiles) {
    if (tile.mesh || notCovering.has(id)) continue;
    if (dirty.has(id) || tile.cancelPending || ready.some((item) => item.id === id)) return true;
  }
  return false;
}
