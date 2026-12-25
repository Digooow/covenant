import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';

/** Tiles que saíram do anel e ainda ficam na tela, no máximo (os mais antigos saem primeiro). */
const MAX_RETIRED_TILES = 96;

export interface FarTileMeshes {
  readonly mesh: Mesh | null;
  readonly impostorMesh: Mesh | null;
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
  private readonly tiles: FarTileMeshes[] = [];

  add(tile: FarTileMeshes): void {
    this.tiles.push(tile);
    while (this.tiles.length > MAX_RETIRED_TILES) {
      const oldest = this.tiles.shift();
      if (oldest) disposeFarTileMeshes(oldest);
    }
  }

  /** Descarta todos (o anel de fora já cobre a área deles). */
  release(): void {
    for (const tile of this.tiles) disposeFarTileMeshes(tile);
    this.tiles.length = 0;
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
