import natureData from './world-nature-kit.data.json';
import type { SceneryKind, SceneryPlacement } from './world-scenery.model';
import rulesData from './world-scenery-rules.data.json';
import { TREE_SPECIES, densityRoom, speciesOfPlacement } from './world-tree-species.model';

/**
 * Copa das árvores (pedido do Rodrigo, 2026-12-26: "numa floresta as árvores crescem e as folhas
 * vão se expandindo até chegar nas folhas da árvore ao lado... não permita as árvores ficarem umas
 * dentro da outra"). Cada árvore sorteada tem uma copa (largura do modelo × escala). Quem nasceria
 * perto demais de uma árvore mais forte some. As que ficam dividem a distância entre elas na
 * proporção da copa de cada uma e a árvore inteira cresce (ou fica menor) até a copa encostar na
 * vizinha, sem cruzar. Só a escala toda muda: espremer a largura achatava as árvores (26/12).
 */
export const CANOPY_KINDS: ReadonlySet<SceneryKind> = new Set(['tree', 'pine', 'deadTree']);

const CANOPY = rulesData.canopy;
const SCALE_RANGES = rulesData.scaleRanges;

/**
 * Raio da copa ÷ altura, na mesma ordem do sorteio do kit (`variant % tamanho`). A caixa do
 * modelo vai até a ponta do galho mais comprido; a massa de folhas é `leafShare` dela.
 */
const TREE_CROWNS: readonly (readonly [heightM: number, radiusShare: number])[] = [
  ...natureData.treeWeights.flatMap(([key, weight]) => {
    const entry = natureData.trees[String(key) as keyof typeof natureData.trees];
    const crown = [Number(entry[1]), (Number(entry[3]) / 2) * CANOPY.leafShare] as const;
    return Array.from({ length: Number(weight) }, () => crown);
  }),
  ...natureData.youngTrees.flatMap(([, heightM, weight, ratio]) =>
    Array.from(
      { length: Number(weight) },
      () => [Number(heightM), (Number(ratio) / 2) * CANOPY.leafShare] as const,
    ),
  ),
];

const PINE_CROWN = [
  Number(natureData.trees.pinheiro[1]),
  (Number(natureData.trees.pinheiro[3]) / 2) * CANOPY.leafShare,
] as const;
const DEAD_TREE_CROWN = [
  CANOPY.deadTreeHeightM,
  (CANOPY.deadTreeRatio / 2) * CANOPY.leafShare,
] as const;

function crownOf(kind: SceneryKind, variant: number): readonly [number, number] {
  if (kind === 'pine') return PINE_CROWN;
  if (kind === 'deadTree') return DEAD_TREE_CROWN;
  return TREE_CROWNS[variant % TREE_CROWNS.length] ?? PINE_CROWN;
}

/** Altura e raio máximo da copa da árvore na cena, em metros. */
export function treeCrown(placement: SceneryPlacement): { heightM: number; radiusM: number } {
  const [heightM, share] = crownOf(placement.kind, placement.variant);
  const height = heightM * placement.scale;
  return { heightM: height, radiusM: height * share };
}

function largestCrownRadiusM(): number {
  const crownOfSpecies = TREE_SPECIES.map((species) => {
    const [heightM, share] = species.kind === 'pine' ? PINE_CROWN : crownOfModel(species.model);
    return (species.heightM[1] / heightM) * heightM * share;
  });
  const dead = DEAD_TREE_CROWN[0] * DEAD_TREE_CROWN[1] * (SCALE_RANGES.deadTree[1] ?? 1);
  return Math.max(dead, ...crownOfSpecies) * CANOPY.maxGrow;
}

function crownOfModel(model: keyof typeof natureData.trees): readonly [number, number] {
  const entry = natureData.trees[model];
  return [Number(entry[1]), (Number(entry[3]) / 2) * CANOPY.leafShare];
}

export const LARGEST_CROWN_RADIUS_M = largestCrownRadiusM();

/** A segunda rodada olha a primeira, que olha as candidatas: três espaços mínimos de alcance. */
const CANOPY_ROUNDS_DEPTH = 3;
/** Maior folga de densidade (espécie solitária pede mais espaço em volta). */
const MAX_ROOM = Math.max(1, ...TREE_SPECIES.map((species) => densityRoom(species)));
const LARGEST_ROOM_M = LARGEST_CROWN_RADIUS_M * MAX_ROOM;

/**
 * Até onde uma árvore do pedaço ainda depende das vizinhas: a copa dela encosta numa vizinha
 * (duas copas máximas) e essa vizinha pode ter sumido por outra (o espaço mínimo).
 */
export const CANOPY_REACH_M =
  LARGEST_CROWN_RADIUS_M * 2 * (1 + CANOPY.spacing * CANOPY_ROUNDS_DEPTH * MAX_ROOM);

export interface CanopyCandidate {
  readonly placement: SceneryPlacement;
  /** A árvore é do pedaço pedido (as da borda só servem de vizinhas). */
  readonly owned: boolean;
}

interface CrownSite {
  readonly placement: SceneryPlacement;
  readonly owned: boolean;
  readonly radiusM: number;
  /** Espaço que a árvore pede em volta: a copa, ou uma parte da altura se a copa for fina. */
  readonly roomM: number;
  readonly rank: number;
}

const TAU = Math.PI * 2;

/**
 * Quem fica com o lugar: decide a sorte (o giro, já sorteado). Pela altura, a floresta virava só
 * carvalho e pinheiro. O espaço pedido vem da copa (ou de parte da altura, se a copa for fina) e
 * da densidade da espécie (fechada, aberta, solitária).
 */
function crownSite(candidate: CanopyCandidate): CrownSite {
  const { placement } = candidate;
  const { heightM, radiusM } = treeCrown(placement);
  const room = densityRoom(speciesOfPlacement(placement.kind, placement.variant));
  const roomM = Math.max(radiusM, heightM * CANOPY.minRoomShare) * room;
  return { ...candidate, radiusM, roomM, rank: placement.yawRad / TAU };
}

function outranks(a: CrownSite, b: CrownSite): boolean {
  if (a.rank !== b.rank) return a.rank > b.rank;
  if (a.placement.x !== b.placement.x) return a.placement.x > b.placement.x;
  return a.placement.z > b.placement.z;
}

/** Chave numérica da célula (a coluna vai em `CELL_ROW_SPAN` linhas): sem texto no laço quente. */
const CELL_ROW_SPAN = 4_194_304;

class SiteGrid {
  private readonly cells = new Map<number, CrownSite[]>();

  constructor(
    sites: readonly CrownSite[],
    private readonly cellM: number,
  ) {
    for (const site of sites) {
      const id = this.cellId(
        Math.floor(site.placement.x / cellM),
        Math.floor(site.placement.z / cellM),
      );
      const bucket = this.cells.get(id);
      if (bucket) bucket.push(site);
      else this.cells.set(id, [site]);
    }
  }

  /** Vizinhas a menos de `rangeM` (sem a própria). */
  near(site: CrownSite, rangeM: number): CrownSite[] {
    const { x, z } = site.placement;
    const span = Math.ceil(rangeM / this.cellM);
    const cx = Math.floor(x / this.cellM);
    const cz = Math.floor(z / this.cellM);
    const found: CrownSite[] = [];
    for (let dz = -span; dz <= span; dz += 1) {
      for (let dx = -span; dx <= span; dx += 1) {
        this.collect(this.cells.get(this.cellId(cx + dx, cz + dz)), site, rangeM, found);
      }
    }
    return found;
  }

  private collect(
    bucket: readonly CrownSite[] | undefined,
    site: CrownSite,
    rangeM: number,
    found: CrownSite[],
  ): void {
    for (const other of bucket ?? []) {
      if (other !== site && gap(site, other) < rangeM) found.push(other);
    }
  }

  private cellId(cx: number, cz: number): number {
    return cx * CELL_ROW_SPAN + cz;
  }
}

function gap(a: CrownSite, b: CrownSite): number {
  return Math.hypot(a.placement.x - b.placement.x, a.placement.z - b.placement.z);
}

function crowds(site: CrownSite, other: CrownSite): boolean {
  return gap(site, other) < CANOPY.spacing * (site.roomM + other.roomM);
}

/** Vizinhas perto demais (o espaço das duas), lidas uma vez da grade. */
function crowdingNeighbours(site: CrownSite, grid: SiteGrid): CrownSite[] {
  return grid
    .near(site, CANOPY.spacing * (site.roomM + LARGEST_ROOM_M))
    .filter((other) => crowds(site, other));
}

interface Box {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

function ownedBox(sites: readonly CrownSite[]): Box {
  const owned = sites.filter((site) => site.owned).map((site) => site.placement);
  return {
    minX: Math.min(...owned.map((p) => p.x)),
    maxX: Math.max(...owned.map((p) => p.x)),
    minZ: Math.min(...owned.map((p) => p.z)),
    maxZ: Math.max(...owned.map((p) => p.z)),
  };
}

function boxGap(box: Box, site: CrownSite): number {
  const { x, z } = site.placement;
  const dx = Math.max(box.minX - x, 0, x - box.maxX);
  const dz = Math.max(box.minZ - z, 0, z - box.maxZ);
  return Math.hypot(dx, dz);
}

/**
 * Duas rodadas: a primeira deixa as de mais sorte; na segunda, quem sumiu por uma árvore que
 * também sumiu volta, se couber entre as que ficaram. Fecha as clareiras sem cruzar copas.
 * Cada rodada só é decidida até onde a seguinte ainda olha (o resto da borda é só vizinha).
 */
function standingSites(sites: readonly CrownSite[], cellM: number): CrownSite[] {
  if (!sites.some((site) => site.owned)) return [];
  const box = ownedBox(sites);
  const fitReach = LARGEST_CROWN_RADIUS_M * 2;
  const roomReach = CANOPY.spacing * LARGEST_ROOM_M * 2;
  const crowding = crowdingMap(
    sites,
    cellM,
    (site) => boxGap(box, site) <= fitReach + roomReach * 2,
  );
  const first = new Set<CrownSite>();
  for (const [site, near] of crowding) {
    if (near.every((other) => !outranks(other, site))) first.add(site);
  }
  const room = new Set<CrownSite>();
  for (const [site, near] of crowding) {
    const inReach = boxGap(box, site) <= fitReach + roomReach;
    if (inReach && !first.has(site) && near.every((other) => !first.has(other))) room.add(site);
  }
  const fits = (site: CrownSite) => boxGap(box, site) <= fitReach;
  const second = [...room].filter(
    (site) =>
      fits(site) &&
      (crowding.get(site) ?? []).every((other) => !room.has(other) || !outranks(other, site)),
  );
  return [...[...first].filter((site) => fits(site)), ...second];
}

/** Vizinhas perto demais de cada árvore que alguma rodada ainda precisa decidir. */
function crowdingMap(
  sites: readonly CrownSite[],
  cellM: number,
  needed: (site: CrownSite) => boolean,
): Map<CrownSite, CrownSite[]> {
  const grid = new SiteGrid(sites, cellM);
  const crowding = new Map<CrownSite, CrownSite[]>();
  for (const site of sites) if (needed(site)) crowding.set(site, crowdingNeighbours(site, grid));
  return crowding;
}

/**
 * Quanto a árvore inteira cresce (acima de 1) ou fica menor (abaixo de 1) para a copa encostar
 * na vizinha: cada par divide a distância na proporção das copas, então nenhuma cruza a outra.
 */
function crownFit(site: CrownSite, grid: SiteGrid): number {
  let radius = site.radiusM * CANOPY.maxGrow;
  for (const other of grid.near(site, site.radiusM * CANOPY.maxGrow + LARGEST_CROWN_RADIUS_M)) {
    const share = (gap(site, other) * site.radiusM) / (site.radiusM + other.radiusM);
    if (share < radius) radius = share;
  }
  return site.radiusM > 0 ? radius / site.radiusM : 1;
}

/**
 * Árvores do pedaço que ficam, com a escala já ajustada à copa das vizinhas. As candidatas da
 * borda entram só como vizinhas: assim dois pedaços lado a lado chegam ao mesmo resultado,
 * sem árvore repetida ou faltando na divisa.
 */
export function thinCanopy(candidates: readonly CanopyCandidate[]): SceneryPlacement[] {
  const cellM = Math.max(1, LARGEST_CROWN_RADIUS_M);
  const standing = standingSites(
    candidates.map((candidate) => crownSite(candidate)),
    cellM,
  );
  const kept = new SiteGrid(standing, cellM);
  return standing
    .filter((site) => site.owned)
    .map((site) => ({ ...site.placement, scale: site.placement.scale * crownFit(site, kept) }));
}
