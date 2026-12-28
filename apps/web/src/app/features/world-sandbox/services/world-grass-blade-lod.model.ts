import type { PlantGeometry } from './world-botanical-primitives.model';

/** Pedaço do buffer de índices que uma distância desenha. */
export interface IndexRange {
  readonly start: number;
  readonly count: number;
}

/** Faixas de índices da touceira: inteira, lâmina reta e lâminas agrupadas. */
export interface BladeLodRanges {
  readonly full: IndexRange;
  readonly straight: IndexRange;
  readonly grouped: IndexRange;
}

/**
 * Distância da câmera até o setor (m). Além de `straightM` a curva da lâmina mede menos de um
 * pixel e ela sai com 1 triângulo. Além de `groupedM` a grama já está na cor do chão (ver
 * `GRASS_GROUND_MERGE`, inteira aos 90 m) e cada 3 lâminas viram 1 com a largura das 3: a mesma
 * área coberta, na mesma cor, com um terço dos triângulos.
 */
export const BLADE_LOD_M = { straightM: 45, groupedM: 110, margin: 6 } as const;
const GROUP = 3;

type Pivots = { readonly pivots?: number[] };

function pushVertex(geo: PlantGeometry & Pivots, from: number, x: number, z: number): void {
  const p = from * 3;
  geo.positions.push(x, geo.positions[p + 1] ?? 0, z);
  geo.normals.push(geo.normals[p] ?? 0, geo.normals[p + 1] ?? 1, geo.normals[p + 2] ?? 0);
  geo.uvs.push(geo.uvs[from * 2] ?? 0, geo.uvs[from * 2 + 1] ?? 0);
  geo.pivots?.push(geo.pivots[from * 2] ?? 0, geo.pivots[from * 2 + 1] ?? 0);
}

/**
 * Acrescenta à touceira as versões de longe, no mesmo buffer. Cada lâmina tem `perBlade` vértices
 * seguidos: os dois primeiros são a base e o último é a ponta.
 */
export function appendBladeLods(geo: PlantGeometry & Pivots, perBlade: number): BladeLodRanges {
  const full = { start: 0, count: geo.indices.length };
  const blades = Math.floor(geo.positions.length / 3 / perBlade);
  for (let i = 0; i < blades; i += 1) {
    geo.indices.push(i * perBlade, i * perBlade + 1, (i + 1) * perBlade - 1);
  }
  const straight = { start: full.count, count: blades * 3 };
  const groups = Math.ceil(blades / GROUP);
  for (let i = 0; i < groups; i += 1) {
    const base = Math.min(i * GROUP + 1, blades - 1) * perBlade;
    const at = (vertex: number, axis: number) => geo.positions[vertex * 3 + axis] ?? 0;
    const mx = (at(base, 0) + at(base + 1, 0)) / 2;
    const mz = (at(base, 2) + at(base + 1, 2)) / 2;
    const wide = (vertex: number) =>
      [mx + (at(vertex, 0) - mx) * GROUP, mz + (at(vertex, 2) - mz) * GROUP] as const;
    const first = geo.positions.length / 3;
    const tip = base + perBlade - 1;
    pushVertex(geo, base, ...wide(base));
    pushVertex(geo, base + 1, ...wide(base + 1));
    pushVertex(geo, tip, at(tip, 0), at(tip, 2));
    geo.indices.push(first, first + 1, first + 2);
  }
  return { full, straight, grouped: { start: straight.start + straight.count, count: groups * 3 } };
}

/** Faixa para a distância; `current` segura a troca por uma folga, para ela não piscar no limite. */
export function bladeLodAt(
  ranges: BladeLodRanges,
  distanceM: number,
  current: IndexRange = ranges.full,
): IndexRange {
  const { straightM, groupedM, margin } = BLADE_LOD_M;
  const slack = (range: IndexRange) => (current === range ? margin : 0);
  if (distanceM > groupedM - slack(ranges.grouped)) return ranges.grouped;
  if (current === ranges.grouped) return ranges.straight;
  return distanceM > straightM - slack(ranges.straight) ? ranges.straight : ranges.full;
}
