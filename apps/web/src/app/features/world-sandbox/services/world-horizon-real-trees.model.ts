import type { WorldMapLayout } from '@covenant/shared';
import type { ChunkKey } from './world-hex-chunk.model';
import data from './world-horizon-forest.data.json';
import {
  type BuildAcc,
  CELL_MAP,
  INV_GRID,
  SPAN,
  growBounds,
  pushOwner,
} from './world-horizon-impostor-acc.util';
import natureData from './world-nature-kit.data.json';
import {
  type SceneryKind,
  type SceneryPlacement,
  generateChunkScenery,
  placementSpread,
} from './world-scenery.model';

const REAL_TREE_KINDS: ReadonlySet<SceneryKind> = new Set(['tree', 'pine', 'deadTree']);
type NatureTreeKey = keyof typeof natureData.trees;
const SPECIES_BY_KEY = new Map(data.species.map((sp) => [sp.key, sp]));
const FALLBACK = data.speciesFallback as Readonly<Record<string, string>>;
/**
 * Mesma lista sorteada do kit da natureza (`variant % tamanho`): adultas e depois as árvores
 * novas (`null`), que são baixas e não ganham cartaz de longe.
 */
const KIT_TREE_KEYS: readonly (NatureTreeKey | null)[] = [
  ...natureData.treeWeights.flatMap(([key, weight]) =>
    Array.from({ length: Number(weight) }, () => String(key) as NatureTreeKey),
  ),
  ...natureData.youngTrees.flatMap(([, , weight]) =>
    Array.from({ length: Number(weight) }, () => null),
  ),
];

function realTreeLook(placement: SceneryPlacement): { cell: number; heightM: number } | null {
  if (placement.kind === 'deadTree') {
    return {
      cell: SPECIES_BY_KEY.get('retorcido')?.cell ?? 2,
      heightM: data.rules.DEAD_TREE_HEIGHT_M,
    };
  }
  const key =
    placement.kind === 'pine'
      ? 'pinheiro'
      : KIT_TREE_KEYS[placement.variant % KIT_TREE_KEYS.length];
  if (!key) return null;
  const species = SPECIES_BY_KEY.get(key) ?? SPECIES_BY_KEY.get(FALLBACK[key] ?? 'carvalho');
  if (!species) return null;
  return { cell: species.cell, heightM: Number(natureData.trees[key][1]) };
}

/** Cartaz no lugar, tamanho e giro exatos de uma árvore de verdade do pedaço. */
function pushRealTree(acc: BuildAcc, key: ChunkKey, placement: SceneryPlacement): void {
  const look = realTreeLook(placement);
  const sp = look ? CELL_MAP.get(look.cell) : undefined;
  if (!look || !sp) return;
  const h = look.heightM * placement.scale * sp.cellScale;
  const w = h * sp.aspect * placementSpread(placement);
  const { x, y, z } = placement;
  acc.matrices.pushTransformY(
    x,
    y,
    z,
    Math.cos(placement.yawRad),
    Math.sin(placement.yawRad),
    w,
    h,
  );
  const pad = data.rules.CELL_UV_PAD;
  acc.meta.push4(
    (look.cell % data.grid) * INV_GRID + pad,
    (data.grid - 1 - Math.floor(look.cell / data.grid)) * INV_GRID + pad,
    SPAN,
    1,
  );
  pushOwner(acc, key);
  growBounds(acc, x, y, z, w, h);
}

export function pushRealTiles(
  acc: BuildAcc,
  layout: WorldMapLayout,
  tile: ChunkKey,
  tileChunks: number,
): void {
  for (let dz = 0; dz < tileChunks; dz += 1) {
    for (let dx = 0; dx < tileChunks; dx += 1) {
      const key = { cx: tile.cx * tileChunks + dx, cz: tile.cz * tileChunks + dz };
      for (const placement of generateChunkScenery(layout, key, REAL_TREE_KINDS)) {
        pushRealTree(acc, key, placement);
      }
    }
  }
}
