import type { TreeFileTier } from './world-scenery-detail.model';
import shellData from './world-leaf-shell.data.json';
import { type Vec3, cross, length, normalize, seededRandom, sub } from './world-tree-vec.util';

/**
 * Folhas de verdade sobre a copa dos modelos prontos (pedido do Rodrigo, 2026-12-26: "algumas
 * arvores estão peladas de folhas, outras as folhas parecem um tufo de algodão... a gente vai
 * precisar de muitas folhas"). A copa do Tripo é uma bolha sólida; aqui ela ganha cachos de
 * folhas e flores (cards do atlas de folhagem) espalhados pela superfície, cada um virado para a
 * câmera, com a luz de uma copa redonda e a cor tirada da textura do próprio modelo naquele
 * ponto. O shader descarta os cachos que caem no tronco (cor de casca) e escolhe folha ou flor
 * pela cor (verde vira folha; vermelho, roxo, rosa e amarelo viram flor).
 */
export type LeafKind = keyof typeof shellData.cells;

export interface LeafShellSpec {
  readonly leaf: LeafKind;
  readonly bloom: LeafKind;
  /** Cachos no `-ultra`; os outros níveis usam uma fração (ver `tiers`). */
  readonly count: number;
  /** Lado do card em metros, na altura do modelo (a escala da instância soma por cima). */
  readonly cardM: number;
  /** Altura (fração da árvore) a partir da qual nasce copa: abaixo disso é tronco. */
  readonly crownFrom: number;
  /** 0 = card todo virado para a câmera, 1 = deitado na superfície da copa. */
  readonly face: number;
  /** Cachos caídos no chão em volta do tronco (flores e folhas da própria copa), no `-ultra`. */
  readonly litter: number;
}

export const LEAF_SHELL_RULES = shellData.rules;
export const LEAF_SHELL_ATLAS_URL = shellData.atlas;
export const LEAF_SHELL_SUFFIX = '-folhagem';

function isLeafKind(value: unknown): value is LeafKind {
  return typeof value === 'string' && Object.hasOwn(shellData.cells, value);
}

function toSpec(raw: readonly (string | number)[]): LeafShellSpec {
  const [leaf, bloom, count, cardM, crownFrom, face, litter = 0] = raw;
  if (!isLeafKind(leaf) || !isLeafKind(bloom)) throw new Error(`Folhagem sem atlas: ${raw}`);
  return {
    leaf,
    bloom,
    count: Number(count),
    cardM: Number(cardM),
    crownFrom: Number(crownFrom),
    face: Number(face),
    litter: Number(litter),
  };
}

const SPECS = new Map(
  Object.entries(shellData.models).map(([file, raw]) => [file, toSpec(raw)] as const),
);

/** Folhagem do arquivo de modelo (sem o sufixo de nível), ou nada se ele não tem copa. */
export function leafShellSpecFor(file: string): LeafShellSpec | undefined {
  return SPECS.get(file);
}

export function leafShellTier(tier: TreeFileTier): {
  readonly count: number;
  readonly size: number;
} {
  return shellData.tiers[tier];
}

/** Células do atlas (folha A, folha B, flor A, flor B) para o shader. */
export function leafShellCells(spec: LeafShellSpec): readonly [number, number, number, number] {
  const [leafA = 0, leafB = 0] = shellData.cells[spec.leaf];
  const [bloomA = 0, bloomB = 0] = shellData.cells[spec.bloom];
  return [leafA, leafB, bloomA, bloomB];
}

/** Giro dos cards: cacho pendente (glicínia) fica quase sempre de pé, pendurado. */
export function leafShellSpin(spec: LeafShellSpec): number {
  return spec.bloom === 'pendente' ? LEAF_SHELL_RULES.hangSpin : LEAF_SHELL_RULES.spin;
}

export interface ShellSource {
  readonly positions: ArrayLike<number>;
  readonly normals: ArrayLike<number>;
  readonly uvs: ArrayLike<number>;
  readonly indices: ArrayLike<number>;
}

export interface ShellGeometry {
  readonly positions: number[];
  readonly normals: number[];
  readonly uvs: number[];
  readonly uvs2: number[];
  readonly indices: number[];
}

interface CrownPick {
  readonly triangles: number[];
  readonly cumulative: number[];
  readonly centerY: number;
}

const CORNERS = [0, 0, 1, 0, 1, 1, 0, 1] as const;

/** Sorteio repetível: a mesma árvore sai sempre com as mesmas folhas. */
export const shellRandom = seededRandom;

export function shellSeed(text: string): number {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16777619);
  return hash >>> 0;
}

function vertex(source: ArrayLike<number>, index: number): Vec3 {
  return [source[index * 3] ?? 0, source[index * 3 + 1] ?? 0, source[index * 3 + 2] ?? 0];
}

function triangleArea([first, second, third]: readonly [Vec3, Vec3, Vec3]): number {
  return 0.5 * length(cross(sub(second, first), sub(third, first)));
}

/** Triângulos da copa (acima de `crownFrom` e fora do tronco), pesados pela área. */
function pickCrown(source: ShellSource, heightM: number, spec: LeafShellSpec): CrownPick {
  const triangles: number[] = [];
  const cumulative: number[] = [];
  let total = 0;
  let weightedY = 0;
  for (let t = 0; t + 2 < source.indices.length; t += 3) {
    const corners = [0, 1, 2].map((k) => vertex(source.positions, source.indices[t + k] ?? 0));
    const [a, b, c] = corners as [Vec3, Vec3, Vec3];
    const cy = (a[1] + b[1] + c[1]) / 3;
    const radial = Math.hypot((a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3);
    if (cy < spec.crownFrom * heightM || radial < LEAF_SHELL_RULES.trunkClear * heightM) continue;
    const area = triangleArea([a, b, c]);
    if (area <= 0) continue;
    total += area;
    weightedY += cy * area;
    triangles.push(t);
    cumulative.push(total);
  }
  return { triangles, cumulative, centerY: total > 0 ? weightedY / total : heightM * 0.65 };
}

function findSlot(cumulative: readonly number[], target: number): number {
  let low = 0;
  let high = cumulative.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((cumulative[mid] ?? 0) < target) low = mid + 1;
    else high = mid;
  }
  return low;
}

function blend(source: ArrayLike<number>, ids: readonly number[], w: Vec3, size: number) {
  return Array.from({ length: size }, (_, axis) =>
    ids.reduce((sum, id, k) => sum + (source[id * size + axis] ?? 0) * (w[k] ?? 0), 0),
  );
}

function blend3(source: ArrayLike<number>, ids: readonly number[], w: Vec3): Vec3 {
  const [x = 0, y = 0, z = 0] = blend(source, ids, w, 3);
  return [x, y, z];
}

interface Anchor {
  readonly position: Vec3;
  readonly normal: Vec3;
  readonly uv: readonly number[];
}

function anchorAt(source: ShellSource, triangle: number, random: () => number): Anchor {
  const ids = [0, 1, 2].map((k) => source.indices[triangle + k] ?? 0);
  let r1 = random();
  let r2 = random();
  if (r1 + r2 > 1) [r1, r2] = [1 - r1, 1 - r2];
  const weights: Vec3 = [1 - r1 - r2, r1, r2];
  return {
    position: blend3(source.positions, ids, weights),
    normal: normalize(blend3(source.normals, ids, weights)),
    uv: blend(source.uvs, ids, weights, 2),
  };
}

/** Luz de copa redonda: parte a normal da bolha, parte o raio a partir do meio da copa. */
function crownNormal(anchor: Anchor, centerY: number): Vec3 {
  const [px, py, pz] = anchor.position;
  const round = normalize([px, py - centerY, pz]);
  const share = LEAF_SHELL_RULES.roundShare;
  return normalize([
    anchor.normal[0] * (1 - share) + round[0] * share,
    anchor.normal[1] * (1 - share) + round[1] * share,
    anchor.normal[2] * (1 - share) + round[2] * share,
  ]);
}

/** Deslocamento do `uv` que marca o card deitado no chão (o shader tira de volta). */
export const LEAF_SHELL_FLAT_UV = 2;

interface ShellCard {
  readonly position: readonly number[];
  readonly normal: readonly number[];
  readonly uv: readonly number[];
  readonly flat: boolean;
}

function pushCard(geometry: ShellGeometry, card: ShellCard): void {
  const base = geometry.positions.length / 3;
  const shift = card.flat ? LEAF_SHELL_FLAT_UV : 0;
  for (let corner = 0; corner < 4; corner += 1) {
    geometry.positions.push(...card.position);
    geometry.normals.push(...card.normal);
    geometry.uvs.push((CORNERS[corner * 2] ?? 0) + shift, CORNERS[corner * 2 + 1] ?? 0);
    geometry.uvs2.push(card.uv[0] ?? 0, card.uv[1] ?? 0);
  }
  geometry.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

interface ShellRun {
  readonly source: ShellSource;
  readonly crown: CrownPick;
  readonly total: number;
  readonly random: () => number;
}

function crownAnchor(run: ShellRun): Anchor {
  const slot = findSlot(run.crown.cumulative, run.random() * run.total);
  return anchorAt(run.source, run.crown.triangles[slot] ?? 0, run.random);
}

/**
 * Flores e folhas caídas em volta do tronco, com a cor de um ponto qualquer da copa. Ficam
 * dentro do alcance das raízes (`world-scenery-rooting`): a árvore desce até o chão mais baixo
 * desse anel, então o tapete não fica no ar numa encosta, só entra na terra do lado de cima.
 */
function pushLitter(geometry: ShellGeometry, run: ShellRun, count: number): void {
  for (let card = 0; card < count; card += 1) {
    const angle = run.random() * Math.PI * 2;
    const reach = LEAF_SHELL_RULES.litterReachM * run.random();
    const lift = LEAF_SHELL_RULES.litterLiftM * (0.8 + run.random() * 0.4);
    pushCard(geometry, {
      position: [Math.cos(angle) * reach, lift, Math.sin(angle) * reach],
      normal: [0, 1, 0],
      uv: crownAnchor(run).uv,
      flat: true,
    });
  }
}

export interface LeafShellAmounts {
  readonly count: number;
  readonly litter: number;
  readonly cardM: number;
  readonly seed: number;
}

/**
 * Cachos espalhados pela copa: 4 vértices no mesmo ponto por cacho (o shader abre o card
 * virado para a câmera), `uv` = canto do card, `uv2` = ponto da textura do modelo (cor).
 * Depois, os caídos no chão (card deitado, `uv` somado de `LEAF_SHELL_FLAT_UV`).
 */
export function buildLeafShellGeometry(
  source: ShellSource,
  heightM: number,
  spec: LeafShellSpec,
  amounts: LeafShellAmounts,
): ShellGeometry {
  const geometry: ShellGeometry = { positions: [], normals: [], uvs: [], uvs2: [], indices: [] };
  const crown = pickCrown(source, heightM, spec);
  const total = crown.cumulative.at(-1) ?? 0;
  if (total <= 0 || amounts.count <= 0) return geometry;
  const run: ShellRun = { source, crown, total, random: shellRandom(amounts.seed) };
  const push = LEAF_SHELL_RULES.push * amounts.cardM;
  for (let card = 0; card < amounts.count; card += 1) {
    const anchor = crownAnchor(run);
    pushCard(geometry, {
      position: anchor.position.map((value, axis) => value + (anchor.normal[axis] ?? 0) * push),
      normal: crownNormal(anchor, crown.centerY),
      uv: anchor.uv,
      flat: false,
    });
  }
  pushLitter(geometry, run, amounts.litter);
  return geometry;
}
