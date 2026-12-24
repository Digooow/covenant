import type { WorldMapLayout } from '@covenant/shared';
import { type ChunkKey, chunkKeyAt } from './world-hex-chunk.model';
import type { SceneryKind, SceneryPlacement } from './world-scenery.model';

/**
 * Troncos das árvores perto de um ponto, para a câmera encostar neles em vez de atravessar.
 * Raio e altura do tronco em escala 1 (a escala de cada árvore multiplica).
 */
export const TRUNK_OBSTACLE: Readonly<
  Partial<Record<SceneryKind, { readonly radiusM: number; readonly heightM: number }>>
> = {
  tree: { radiusM: 0.36, heightM: 10.5 },
  pine: { radiusM: 0.3, heightM: 12 },
  deadTree: { radiusM: 0.28, heightM: 8 },
};

export type TrunkVisit = (
  x: number,
  z: number,
  baseY: number,
  radiusM: number,
  heightM: number,
) => void;

export type TrunkLookup = (x: number, z: number, reachM: number, visit: TrunkVisit) => void;

export type ChunkPlacementsReader = (key: ChunkKey) => readonly SceneryPlacement[] | undefined;

const TRUNKS_BY_CHUNK = new WeakMap<readonly SceneryPlacement[], readonly SceneryPlacement[]>();

export function trunkPlacements(
  placements: readonly SceneryPlacement[],
): readonly SceneryPlacement[] {
  const cached = TRUNKS_BY_CHUNK.get(placements);
  if (cached) return cached;
  const trunks = placements.filter((placement) => TRUNK_OBSTACLE[placement.kind] !== undefined);
  TRUNKS_BY_CHUNK.set(placements, trunks);
  return trunks;
}

function visitChunkTrunks(
  placements: readonly SceneryPlacement[],
  x: number,
  z: number,
  reachM: number,
  visit: TrunkVisit,
): void {
  for (const trunk of trunkPlacements(placements)) {
    const shape = TRUNK_OBSTACLE[trunk.kind];
    if (!shape) continue;
    const radiusM = shape.radiusM * trunk.scale;
    if (Math.abs(trunk.x - x) > reachM + radiusM || Math.abs(trunk.z - z) > reachM + radiusM) {
      continue;
    }
    visit(trunk.x, trunk.z, trunk.y, radiusM, shape.heightM * trunk.scale);
  }
}

export function forEachTrunkNear(
  layout: WorldMapLayout,
  readChunk: ChunkPlacementsReader,
  x: number,
  z: number,
  reachM: number,
  visit: TrunkVisit,
): void {
  const low = chunkKeyAt(layout, x - reachM, z - reachM);
  const high = chunkKeyAt(layout, x + reachM, z + reachM);
  for (let cz = Math.min(low.cz, high.cz); cz <= Math.max(low.cz, high.cz); cz++) {
    for (let cx = Math.min(low.cx, high.cx); cx <= Math.max(low.cx, high.cx); cx++) {
      const placements = readChunk({ cx, cz });
      if (placements) visitChunkTrunks(placements, x, z, reachM, visit);
    }
  }
}
