import {
  type HexIndex,
  type WorldMapLayout,
  hexColumnSpacing,
  hexRowSpacing,
} from '@covenant/shared';
import type { ChunkKey } from './world-hex-chunk.model';
import type { SceneryKind, SceneryPlacement } from './world-scenery.model';
import rulesData from './world-scenery-rules.data.json';
import {
  CANOPY_KINDS,
  CANOPY_REACH_M,
  type CanopyCandidate,
  thinCanopy,
} from './world-tree-canopy.model';

/** Sorteio de um hexágono (o mesmo do gerador do cenário), só com os tipos pedidos. */
export type HexSceneryReader = (
  layout: WorldMapLayout,
  index: HexIndex,
  kinds: ReadonlySet<SceneryKind>,
) => readonly SceneryPlacement[];

const CACHE_HEXES = rulesData.canopy.cacheHexes;
const CANDIDATES_PER_HEX = rulesData.canopy.candidatesPerHex;
const NO_TREES: readonly SceneryPlacement[] = [];
const TREE_CACHE = new WeakMap<WorldMapLayout, Map<string, readonly SceneryPlacement[]>>();

/** Árvores sorteadas do hexágono, antes do espaçamento (guardadas: os pedaços vizinhos reusam). */
function hexTrees(
  layout: WorldMapLayout,
  index: HexIndex,
  read: HexSceneryReader,
): readonly SceneryPlacement[] {
  let cache = TREE_CACHE.get(layout);
  if (!cache) {
    cache = new Map();
    TREE_CACHE.set(layout, cache);
  }
  const id = `${index.col}:${index.row}`;
  const cached = cache.get(id);
  if (cached) return cached;
  // Uma candidata por hexágono (1 a cada ~16 m²) já sobra para copas de 10 a 30 m de largura,
  // e a metade das candidatas deixa o espaçamento bem mais rápido.
  const found = read(layout, index, CANOPY_KINDS).slice(0, CANDIDATES_PER_HEX);
  const trees = found.length > 0 ? found : NO_TREES;
  if (cache.size >= CACHE_HEXES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(id, trees);
  return trees;
}

/**
 * Árvores do pedaço já espaçadas, lendo as da borda (até onde a copa alcança) como vizinhas:
 * cada pedaço chega à mesma floresta que o vizinho, sem árvore repetida ou faltando na divisa.
 */
export function chunkCanopy(
  layout: WorldMapLayout,
  key: ChunkKey,
  read: HexSceneryReader,
): SceneryPlacement[] {
  const size = layout.chunkHexes;
  const marginCols = Math.ceil(CANOPY_REACH_M / hexColumnSpacing(layout.hexRadiusM)) + 1;
  const marginRows = Math.ceil(CANOPY_REACH_M / hexRowSpacing(layout.hexRadiusM)) + 1;
  const firstCol = key.cx * size;
  const firstRow = key.cz * size;
  const candidates: CanopyCandidate[] = [];
  for (let row = firstRow - marginRows; row < firstRow + size + marginRows; row += 1) {
    const rowOwned = row >= firstRow && row < firstRow + size;
    for (let col = firstCol - marginCols; col < firstCol + size + marginCols; col += 1) {
      const owned = rowOwned && col >= firstCol && col < firstCol + size;
      for (const placement of hexTrees(layout, { col, row }, read)) {
        candidates.push({ placement, owned });
      }
    }
  }
  return thinCanopy(candidates);
}
