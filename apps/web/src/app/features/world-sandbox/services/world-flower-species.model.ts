import {
  type PlantGeometry,
  type Vec3,
  emptyPlantGeometry,
  pushArchedBlade,
  pushBlossomHead,
  pushCrossedStem,
  pushCurvedLeaf,
  pushDomedDisk,
  pushRosette,
  pushSculptedPetal,
  seededUnit,
} from './world-botanical-primitives.model';
import { readNumberArray, toNum3, toNum4 } from './world-data-tuple.util';
import flowerData from './world-flower-species.data.json';
import { flowerGeometry, grassClumpGeometry } from './world-grass-geometry.model';

export const PLANT_PAINT = { LEAF: 0, TINT: 1, YELLOW: 2, WHITE: 3, DARK: 4 } as const;
export const FLOWER_SPECIES = [
  'denteDeLeao',
  'denteDeLeaoSemente',
  'margarida',
  'papoula',
  'espigaRoxa',
  'florSilvestre',
  'trevo',
  'tanchagem',
] as const;
export type FlowerSpecies = (typeof FLOWER_SPECIES)[number];

type Quad = readonly [number, number, number, number];
type HeadTuple = readonly [number, number, number, number, number, number];
type RingTuple = readonly [number, number, number, number, number, number, number, number];
type DomeTuple = readonly [number, number, number, number, number];
interface StemRecipe {
  readonly base: Vec3;
  readonly stem: Quad;
  readonly exactWidth?: boolean;
  readonly head?: HeadTuple;
  readonly ring?: RingTuple;
  readonly dome?: DomeTuple;
  readonly side?: boolean;
  readonly spire?: boolean;
}
interface SpeciesRecipe {
  readonly clump?: boolean;
  readonly rosette: readonly [number, Quad, number];
  readonly stems: readonly StemRecipe[];
}

function toHeadTuple(v: readonly number[]): HeadTuple {
  return [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 0, v[4] ?? 0, v[5] ?? 0];
}

function toRingTuple(v: readonly number[]): RingTuple {
  return [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 0, v[4] ?? 0, v[5] ?? 0, v[6] ?? 0, v[7] ?? 0];
}

function toDomeTuple(v: readonly number[]): DomeTuple {
  return [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 0, v[4] ?? 0];
}

function toStemRecipe(raw: Record<string, unknown>): StemRecipe {
  const head = Array.isArray(raw['head']) ? toHeadTuple(readNumberArray(raw['head'])) : undefined;
  const ring = Array.isArray(raw['ring']) ? toRingTuple(readNumberArray(raw['ring'])) : undefined;
  const dome = Array.isArray(raw['dome']) ? toDomeTuple(readNumberArray(raw['dome'])) : undefined;
  return {
    base: toNum3(readNumberArray(raw['base'])),
    stem: toNum4(readNumberArray(raw['stem'])),
    ...(raw['exactWidth'] === true ? { exactWidth: true } : {}),
    ...(head ? { head } : {}),
    ...(ring ? { ring } : {}),
    ...(dome ? { dome } : {}),
    ...(raw['side'] === true ? { side: true } : {}),
    ...(raw['spire'] === true ? { spire: true } : {}),
  };
}

function toSpeciesRecipe(raw: {
  readonly clump?: boolean;
  readonly rosette: readonly unknown[];
  readonly stems: readonly Record<string, unknown>[];
}): SpeciesRecipe {
  const count = typeof raw.rosette[0] === 'number' ? raw.rosette[0] : 0;
  const leaf = toNum4(readNumberArray(raw.rosette[1]));
  const seed = typeof raw.rosette[2] === 'number' ? raw.rosette[2] : 0;
  return {
    ...(raw.clump === true ? { clump: true } : {}),
    rosette: [count, leaf, seed],
    stems: raw.stems.map((stem) => toStemRecipe(stem)),
  };
}

const STEM_WIDTH_M = 0.007;
const RECIPES: Record<string, SpeciesRecipe> = Object.fromEntries(
  Object.entries(flowerData.recipes).map(([key, value]) => [key, toSpeciesRecipe(value)]),
);

const applyHead = (geo: PlantGeometry, at: Vec3, h: HeadTuple): void =>
  pushBlossomHead(geo, at, {
    petals: h[0],
    radius: h[1],
    pitch: h[2],
    cup: h[3],
    petalPaint: h[4],
    centerPaint: h[5],
  });

function applySpire(geo: PlantGeometry, base: Vec3, top: Vec3, height: number): void {
  for (let r = 0; r < 5; r += 1) {
    const t = 0.52 + r * 0.095;
    const at: Vec3 = [
      base[0] + (top[0] - base[0]) * t * t,
      height * t,
      base[2] + (top[2] - base[2]) * t * t,
    ];
    const len = 0.028 - r * 0.0028;
    for (let p = 0; p < 3; p += 1) {
      pushSculptedPetal(geo, at, {
        yaw: (p / 3) * Math.PI * 2 + r * 0.95,
        pitch: 0.32,
        length: len,
        width: len * 0.55,
        cup: 0.006,
        paint: PLANT_PAINT.TINT,
      });
    }
  }
}

function applyStem(geo: PlantGeometry, entry: StemRecipe): void {
  const [height, width, lean, yaw] = entry.stem;
  const stemWidth = entry.exactWidth ? width : STEM_WIDTH_M * width;
  const top = pushCrossedStem(geo, entry.base, [height, stemWidth, lean, yaw]);
  if (entry.head) {
    applyHead(geo, top, entry.head);
  }
  if (entry.ring) {
    const [count, yOff, yawOff, pitch, length, petalW, cup, paint] = entry.ring;
    const at: Vec3 = [top[0], top[1] + yOff, top[2]];
    for (let i = 0; i < count; i += 1) {
      pushSculptedPetal(geo, at, {
        yaw: (i / count) * Math.PI * 2 + yawOff,
        pitch,
        length,
        width: petalW,
        cup,
        paint,
      });
    }
  }
  if (entry.dome) {
    const [yOff, radius, domeH, segments, paint] = entry.dome;
    pushDomedDisk(geo, [top[0], top[1] + yOff, top[2]], { radius, height: domeH, segments, paint });
  }
  if (entry.side) {
    const sideYaw = yaw + 1.2;
    const sideTop: Vec3 = [
      top[0] + Math.cos(sideYaw) * 0.035,
      top[1] - 0.03,
      top[2] + Math.sin(sideYaw) * 0.035,
    ];
    pushArchedBlade(
      geo,
      [top[0] * 0.65, height * 0.65, top[2] * 0.65],
      [0.07, 0.005, 0.02],
      sideYaw,
      1,
    );
    applyHead(geo, sideTop, [4, 0.017, 0.28, 0.005, PLANT_PAINT.WHITE, PLANT_PAINT.YELLOW]);
  }
  if (entry.spire) {
    applySpire(geo, entry.base, top, height);
  }
}

function clover(): PlantGeometry {
  const geo = emptyPlantGeometry();
  for (let i = 0; i < 5; i += 1) {
    const yaw = (i / 5) * Math.PI * 2 + seededUnit(340 + i) * 0.6;
    const reach = 0.04 + seededUnit(350 + i) * 0.09;
    const hub: Vec3 = [
      Math.cos(yaw) * reach,
      0.045 + seededUnit(360 + i) * 0.035,
      Math.sin(yaw) * reach,
    ];
    pushArchedBlade(geo, [hub[0] * 0.4, 0, hub[2] * 0.4], [hub[1], 0.004, 0.02], yaw, 1);
    for (let leaf = 0; leaf < 3; leaf += 1) {
      pushCurvedLeaf(geo, hub, {
        yaw: yaw + (leaf / 3) * Math.PI * 2,
        length: 0.042,
        width: 0.022,
        arch: 0.012,
        droop: 0.016,
        paint: PLANT_PAINT.LEAF,
      });
    }
  }
  const heads: readonly Vec3[] = [
    [0.02, 0.1, 0.01],
    [-0.05, 0.085, 0.04],
  ];
  for (const at of heads) {
    applyHead(geo, at, [5, 0.016, 0.35, 0.005, PLANT_PAINT.WHITE, PLANT_PAINT.WHITE]);
  }
  return geo;
}

export function speciesGeometry(species: FlowerSpecies): PlantGeometry {
  if (species === 'florSilvestre') {
    return flowerGeometry();
  }
  if (species === 'trevo') {
    return clover();
  }
  const recipe = RECIPES[species];
  if (!recipe) {
    return emptyPlantGeometry();
  }
  const geo = recipe.clump ? grassClumpGeometry(2, 1, 1) : emptyPlantGeometry();
  pushRosette(geo, recipe.rosette[0], recipe.rosette[1], recipe.rosette[2]);
  for (const stem of recipe.stems) {
    applyStem(geo, stem);
  }
  return geo;
}
