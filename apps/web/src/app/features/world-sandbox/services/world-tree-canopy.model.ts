import natureData from './world-nature-kit.data.json';
import type { SceneryKind, SceneryPlacement } from './world-scenery.model';
import rulesData from './world-scenery-rules.data.json';

/**
 * Copa das árvores (pedido do Rodrigo, 2026-12-26: "numa floresta as árvores crescem e as folhas
 * vão se expandindo até chegar nas folhas da árvore ao lado... não permita as árvores ficarem umas
 * dentro da outra"). Cada árvore sorteada tem uma copa (largura do modelo × escala). Quem nasceria
 * perto demais de uma árvore mais forte some. As que ficam dividem a distância entre elas na
 * proporção da copa de cada uma: a copa cresce até encostar na vizinha, sem cruzar.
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
  const tallest = (kind: 'tree' | 'pine' | 'deadTree', crowns: readonly (readonly number[])[]) =>
    Math.max(...crowns.map(([h = 0, share = 0]) => h * share)) * (SCALE_RANGES[kind][1] ?? 1);
  return Math.max(
    tallest('tree', TREE_CROWNS),
    tallest('pine', [PINE_CROWN]),
    tallest('deadTree', [DEAD_TREE_CROWN]),
  );
}

export const LARGEST_CROWN_RADIUS_M = largestCrownRadiusM();

/** A segunda rodada olha a primeira, que olha as candidatas: três espaços mínimos de alcance. */
const CANOPY_ROUNDS_DEPTH = 3;

/**
 * Até onde uma árvore do pedaço ainda depende das vizinhas: a copa dela encosta numa vizinha
 * (duas copas máximas) e essa vizinha pode ter sumido por outra (o espaço mínimo).
 */
export const CANOPY_REACH_M =
  LARGEST_CROWN_RADIUS_M * 2 * (CANOPY.maxSpread + CANOPY.spacing * CANOPY_ROUNDS_DEPTH);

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
  readonly adult: boolean;
  readonly rank: number;
}

const TAU = Math.PI * 2;

/**
 * Quem fica com o lugar: a adulta sempre ganha da muda; entre adultas, decide a sorte (o giro,
 * já sorteado). Pela altura, a floresta virava só carvalho e pinheiro; assim as espécies ficam
 * na proporção do bioma e as mudas só nascem nas clareiras.
 */
function crownSite(candidate: CanopyCandidate): CrownSite {
  const { heightM, radiusM } = treeCrown(candidate.placement);
  const luck = candidate.placement.yawRad / TAU;
  const adult = heightM >= CANOPY.adultM;
  const roomM = Math.max(radiusM, heightM * CANOPY.minRoomShare);
  return { ...candidate, radiusM, roomM, adult, rank: (adult ? 1 : 0) + luck };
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

function nearRoom(site: CrownSite, grid: SiteGrid): CrownSite[] {
  return grid.near(site, CANOPY.spacing * (site.roomM + LARGEST_CROWN_RADIUS_M));
}

/** Some quem tem uma árvore mais forte mais perto que o espaço mínimo entre as duas. */
function survives(site: CrownSite, grid: SiteGrid): boolean {
  return nearRoom(site, grid).every((other) => !outranks(other, site) || !crowds(site, other));
}

/**
 * Duas rodadas: a primeira deixa as mais fortes; na segunda, a adulta que sumiu por uma árvore
 * que também sumiu volta, se couber entre as que ficaram. Fecha as clareiras sem cruzar copas.
 */
function standingSites(sites: readonly CrownSite[], cellM: number): CrownSite[] {
  const all = new SiteGrid(sites, cellM);
  const first = sites.filter((site) => survives(site, all));
  const firstGrid = new SiteGrid(first, cellM);
  const chosen = new Set(first);
  const room = sites.filter(
    (site) =>
      site.adult &&
      !chosen.has(site) &&
      nearRoom(site, firstGrid).every((other) => !crowds(site, other)),
  );
  const roomGrid = new SiteGrid(room, cellM);
  return [...first, ...room.filter((site) => survives(site, roomGrid))];
}

/**
 * Copa final ÷ copa do modelo: cresce até encostar na vizinha, dividindo o espaço na proporção
 * das duas, e pode passar um pouco do modelo para fechar a clareira (copa mais larga).
 */
function crownSpread(site: CrownSite, grid: SiteGrid): number {
  let radius = site.radiusM * CANOPY.maxSpread;
  for (const other of grid.near(site, (site.radiusM + LARGEST_CROWN_RADIUS_M) * CANOPY.maxSpread)) {
    const share = (gap(site, other) * site.radiusM) / (site.radiusM + other.radiusM);
    if (share < radius) radius = share;
  }
  return site.radiusM > 0 ? radius / site.radiusM : 1;
}

/**
 * Árvores do pedaço que ficam, cada uma com `spread` (largura da copa ÷ largura do modelo).
 * As candidatas da borda entram só como vizinhas: assim dois pedaços lado a lado chegam ao
 * mesmo resultado, sem árvore repetida ou faltando na divisa.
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
    .map((site) => ({ ...site.placement, spread: crownSpread(site, kept) }));
}
