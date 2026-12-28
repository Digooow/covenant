import type { TreeFileTier } from './world-scenery-detail.model';
import stylizedData from './world-stylized-tree.data.json';
import {
  type TreeGeometry,
  emptyGeometry,
  fitGeometryHeight,
  mergeGeometry,
} from './world-tree-geometry.util';
import { buildBarkGeometry } from './world-tree-mesh.model';
import {
  TREE_SPECIES,
  type TreeProfile,
  type TreeSkeleton,
  type TreeSpeciesKey,
  growTreeSkeleton,
} from './world-tree-skeleton.model';
import { type Vec3, add, length, normalize, seededRandom, sub } from './world-tree-vec.util';

export type StylizedSpeciesPaletteKey = keyof typeof stylizedData.palettes;

export interface StylizedTreePalette {
  readonly shadow: readonly [number, number, number];
  readonly mid: readonly [number, number, number];
  readonly light: readonly [number, number, number];
  readonly barkDark: readonly [number, number, number];
  readonly barkLight: readonly [number, number, number];
  readonly skeletonKey: TreeSpeciesKey;
  readonly conifer?: boolean;
  readonly droop?: boolean;
}

export const STYLIZED_TREE_PALETTES = stylizedData.palettes as unknown as Readonly<
  Record<StylizedSpeciesPaletteKey, StylizedTreePalette>
>;

interface TierBudget {
  readonly puffs: number;
  readonly segLon: number;
  readonly segLat: number;
  readonly barkMaxLevel: number;
  readonly radialScale: number;
  readonly sectionScale: number;
  readonly coniferTiers: number;
}

const TIER_BUDGETS = stylizedData.tiers as Readonly<Record<TreeFileTier, TierBudget>>;
const SPECIES_MAP = stylizedData.speciesMap as Readonly<Record<string, StylizedSpeciesPaletteKey>>;

export const STYLIZED_TREE_MODES = {
  PARAM: 'arvores',
  TRIPO: 'tripo',
  PROCEDURAL: 'procedural',
} as const;

export function shouldUseStylizedTrees(search: string): boolean {
  const mode = new URLSearchParams(search).get(STYLIZED_TREE_MODES.PARAM);
  return mode !== STYLIZED_TREE_MODES.TRIPO && mode !== STYLIZED_TREE_MODES.PROCEDURAL;
}

interface PuffPlacement {
  readonly center: Vec3;
  readonly radiusXZ: number;
  readonly radiusY: number;
  readonly toneSeed: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function ellipsoidNormalAt(skeleton: TreeSkeleton, point: Vec3): Vec3 {
  const rel = sub(point, skeleton.crownCenter);
  const r = skeleton.crownRadius;
  return normalize([
    rel[0] / Math.max(r[0] * r[0], 0.01),
    rel[1] / Math.max(r[1] * r[1], 0.01),
    rel[2] / Math.max(r[2] * r[2], 0.01),
  ]);
}

function pushOrganicPuff(
  geo: TreeGeometry,
  skeleton: TreeSkeleton,
  puff: PuffPlacement,
  budget: TierBudget,
  rand: () => number,
): void {
  const { segLon, segLat } = budget;
  const base = geo.positions.length / 3;
  const phase = rand() * Math.PI * 2;
  const minY = skeleton.crownCenter[1] - skeleton.crownRadius[1];
  const spanY = Math.max(skeleton.crownRadius[1] * 2, 0.5);
  const maxR = Math.max(skeleton.crownRadius[0], skeleton.crownRadius[2], 0.5);

  for (let lat = 0; lat <= segLat; lat += 1) {
    const v = lat / segLat;
    const phi = v * Math.PI;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);
    for (let lon = 0; lon <= segLon; lon += 1) {
      const u = lon / segLon;
      const theta = u * Math.PI * 2;
      const localDir: Vec3 = [sinPhi * Math.cos(theta), cosPhi, sinPhi * Math.sin(theta)];
      const wobble =
        1 +
        0.13 * Math.sin(localDir[0] * 3.1 + phase) * Math.cos(localDir[2] * 2.9 - phase) +
        0.07 * Math.sin(localDir[1] * 4.2 + phase * 1.3);
      const px = puff.center[0] + localDir[0] * puff.radiusXZ * wobble;
      const py = puff.center[1] + localDir[1] * puff.radiusY * wobble;
      const pz = puff.center[2] + localDir[2] * puff.radiusXZ * wobble;
      const crownNorm = ellipsoidNormalAt(skeleton, [px, py, pz]);
      const blended = normalize([
        crownNorm[0] * 0.75 + localDir[0] * 0.25,
        crownNorm[1] * 0.75 + localDir[1] * 0.25,
        crownNorm[2] * 0.75 + localDir[2] * 0.25,
      ]);
      geo.positions.push(px, py, pz);
      geo.normals.push(blended[0], blended[1], blended[2]);
      geo.uvs.push(u, v);
      // r = tom do tufo, g = altura relativa na copa, b = borda externa, a = flag copa (1)
      geo.colors.push(
        puff.toneSeed,
        clamp01((py - minY) / spanY),
        clamp01(Math.hypot(px, pz) / maxR),
        1,
      );
    }
  }

  const stride = segLon + 1;
  for (let lat = 0; lat < segLat; lat += 1) {
    for (let lon = 0; lon < segLon; lon += 1) {
      const a = base + lat * stride + lon;
      const b = a + stride;
      geo.indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
}

function broadleafPuffs(
  skeleton: TreeSkeleton,
  count: number,
  droop: boolean,
  rand: () => number,
): PuffPlacement[] {
  const tips = skeleton.branches
    .filter((branch) => branch.level === 1 || branch.level === 2)
    .map((branch) => branch.points.at(-1))
    .filter((point): point is Vec3 => point !== undefined);
  const [cx, cy, cz] = skeleton.crownCenter;
  const [rx, ry, rz] = skeleton.crownRadius;
  const baseRadius = Math.max(rx, rz) * (count <= 8 ? 0.56 : 0.42);
  const puffs: PuffPlacement[] = [];
  for (let i = 0; i < count; i += 1) {
    const useTip = tips.length > 0 && i < Math.min(tips.length, Math.ceil(count * 0.65));
    let center: Vec3;
    if (useTip) {
      const tip = tips[(i * 7) % tips.length] ?? skeleton.crownCenter;
      center = add(tip, [
        (rand() - 0.5) * baseRadius * 0.65,
        (rand() - 0.25) * baseRadius * 0.35,
        (rand() - 0.5) * baseRadius * 0.65,
      ]);
    } else {
      const angle = i * 2.39996 + rand() * 0.35;
      const radial = Math.sqrt((i + 0.5) / count) * 0.78;
      const lift = (rand() - 0.35) * ry * 0.72;
      center = [cx + Math.cos(angle) * rx * radial, cy + lift, cz + Math.sin(angle) * rz * radial];
    }
    const size = baseRadius * (0.76 + rand() * 0.46);
    puffs.push({
      center,
      radiusXZ: size * (droop ? 0.9 : 1.08),
      radiusY: size * (droop ? 1.1 : 0.72),
      toneSeed: 0.2 + rand() * 0.8,
    });
  }
  return puffs;
}

function coniferPuffs(heightM: number, tiers: number, rand: () => number): PuffPlacement[] {
  const puffs: PuffPlacement[] = [];
  const baseY = heightM * 0.26;
  const spanY = heightM * 0.7;
  for (let tier = 0; tier < tiers; tier += 1) {
    const t = tier / Math.max(1, tiers - 1);
    const y = baseY + spanY * t;
    const ringRadius = heightM * (0.21 * (1 - t * 0.78));
    const puffCount = t > 0.8 ? 1 : Math.max(3, Math.round(6 - t * 3));
    const puffR = heightM * (0.14 - t * 0.05);
    for (let k = 0; k < puffCount; k += 1) {
      const angle = (k / puffCount) * Math.PI * 2 + tier * 0.75 + rand() * 0.25;
      puffs.push({
        center:
          puffCount === 1
            ? [0, y + puffR * 0.45, 0]
            : [Math.cos(angle) * ringRadius, y, Math.sin(angle) * ringRadius],
        radiusXZ: puffR * (0.9 + rand() * 0.22),
        radiusY: puffR * (puffCount === 1 ? 1.25 : 0.78),
        toneSeed: 0.25 + rand() * 0.75,
      });
    }
  }
  return puffs;
}

function barkSkeletonFor(
  palette: StylizedTreePalette,
  heightM: number,
  seed: number,
  budget: TierBudget,
): TreeSkeleton {
  const base = TREE_SPECIES[palette.skeletonKey];
  const profile: TreeProfile = {
    ...base,
    key: palette.skeletonKey,
    seed,
    trunkRadius: palette.conifer ? 0.022 : base.trunkRadius * 1.15,
    crownFlatten: palette.conifer ? 1.3 : base.crownFlatten,
    barkMaxLevel: palette.conifer ? 0 : budget.barkMaxLevel,
  };
  return growTreeSkeleton(palette.skeletonKey, 0, heightM, profile);
}

/** Constrói uma árvore estilizada em tufos limpos (tronco + galhos + copa volumosa). */
export function buildStylizedTreeGeometry(
  paletteKey: StylizedSpeciesPaletteKey,
  heightM: number,
  tier: TreeFileTier,
  variantSeed = 1,
): TreeGeometry {
  const palette = STYLIZED_TREE_PALETTES[paletteKey];
  const budget = TIER_BUDGETS[tier];
  const seed = Math.abs(Math.floor(variantSeed * 7919 + heightM * 131));
  const rand = seededRandom(seed);
  const skeleton = barkSkeletonFor(palette, heightM, seed, budget);
  const bark = buildBarkGeometry(skeleton, {
    barkMaxLevel: palette.conifer ? 0 : budget.barkMaxLevel,
    radialScale: budget.radialScale,
    sectionScale: budget.sectionScale,
    cardKeep: 1,
  });
  for (let i = 3; i < bark.colors.length; i += 4) bark.colors[i] = 0;
  const canopy = emptyGeometry();
  const puffs = palette.conifer
    ? coniferPuffs(heightM, budget.coniferTiers, rand)
    : broadleafPuffs(skeleton, budget.puffs, palette.droop === true, rand);
  for (const puff of puffs) pushOrganicPuff(canopy, skeleton, puff, budget, rand);
  const group = length(skeleton.crownRadius) > 0 ? [bark, canopy] : [bark];
  const minY = Math.min(...bark.positions.filter((_, i) => i % 3 === 1), 0);
  if (minY !== 0) {
    for (const geo of group) {
      for (let i = 1; i < geo.positions.length; i += 3) {
        geo.positions[i] = (geo.positions[i] ?? 0) - minY;
      }
    }
  }
  fitGeometryHeight(group, heightM);
  return mergeGeometry(bark, canopy);
}

export function stylizedPaletteKeyForSpecies(speciesFile: string): StylizedSpeciesPaletteKey {
  return SPECIES_MAP[speciesFile.replace(/^env_arvore_/, '')] ?? 'carvalhoAnciao';
}
