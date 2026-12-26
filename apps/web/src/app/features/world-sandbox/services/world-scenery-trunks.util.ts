import type { WorldMapLayout } from '@covenant/shared';
import { type ChunkKey, chunkKeyAt } from './world-hex-chunk.model';
import { type SceneryFootprint, placedFootprintCenter } from './world-scenery-footprint.model';
import { type SceneryKind, type SceneryPlacement, placementSpread } from './world-scenery.model';

/**
 * Troncos das árvores perto de um ponto, para a câmera encostar neles em vez de atravessar.
 * Com o kit da natureza, raio e altura saem da pegada medida no modelo (a mesma do colisor);
 * sem ele, estes valores em escala 1 (a escala de cada árvore multiplica).
 */
export const TRUNK_OBSTACLE: Readonly<
  Partial<Record<SceneryKind, { readonly radiusM: number; readonly heightM: number }>>
> = {
  tree: { radiusM: 0.5, heightM: 16 },
  pine: { radiusM: 0.5, heightM: 22 },
  deadTree: { radiusM: 0.3, heightM: 8 },
};

/** Pegada medida do modelo da árvore (ver `footprintLookupFor`), quando o kit já carregou. */
export type TrunkFootprints = (placement: SceneryPlacement) => SceneryFootprint | undefined;

const NO_TRUNK_FOOTPRINTS: TrunkFootprints = () => undefined;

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

interface TrunkQuery {
  readonly x: number;
  readonly z: number;
  readonly reachM: number;
  readonly visit: TrunkVisit;
  readonly footprints: TrunkFootprints;
}

function visitChunkTrunks(placements: readonly SceneryPlacement[], query: TrunkQuery): void {
  const { x, z, reachM } = query;
  for (const trunk of trunkPlacements(placements)) {
    const measured = query.footprints(trunk);
    const shape = measured ?? TRUNK_OBSTACLE[trunk.kind];
    if (!shape) continue;
    const radiusM = shape.radiusM * trunk.scale * placementSpread(trunk);
    const center = measured ? placedFootprintCenter(trunk, measured) : trunk;
    if (Math.abs(center.x - x) > reachM + radiusM || Math.abs(center.z - z) > reachM + radiusM) {
      continue;
    }
    query.visit(center.x, center.z, trunk.y, radiusM, shape.heightM * trunk.scale);
  }
}

export function forEachTrunkNear(
  layout: WorldMapLayout,
  readChunk: ChunkPlacementsReader,
  x: number,
  z: number,
  reachM: number,
  visit: TrunkVisit,
  footprints: TrunkFootprints = NO_TRUNK_FOOTPRINTS,
): void {
  const query: TrunkQuery = { x, z, reachM, visit, footprints };
  const low = chunkKeyAt(layout, x - reachM, z - reachM);
  const high = chunkKeyAt(layout, x + reachM, z + reachM);
  for (let cz = Math.min(low.cz, high.cz); cz <= Math.max(low.cz, high.cz); cz++) {
    for (let cx = Math.min(low.cx, high.cx); cx <= Math.max(low.cx, high.cx); cx++) {
      const placements = readChunk({ cx, cz });
      if (placements) visitChunkTrunks(placements, query);
    }
  }
}
