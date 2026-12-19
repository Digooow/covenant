import {
  type PlantGeometry,
  type Vec3,
  emptyPlantGeometry,
  pushArchedBlade,
  pushCurvedLeaf,
  pushRosette,
  pushSculptedPetal,
  seededUnit,
} from './world-botanical-primitives.model';
import { type BatchWriter, type CellContext, cellCount, jitter } from './world-grass-batch.model';
import { coverNoise } from './world-ground-cover.model';
import { PLANT_PAINT } from './world-flower-species.model';
import { type Rgb, clumpHeightFactor, herbTint, valueNoise } from './world-grass-variety.model';

/**
 * Ervas que quebram a altura uniforme do gramado: capim com espiga (mais alto, fino, com
 * cabeça de sementes dourada) e erva de folha larga (média, folhas largas arqueadas, às vezes
 * avermelhada). Crescem em colônias, não espalhadas por igual.
 */

const SEED_GRASS = {
  BLADES: 5,
  BLADE_HEIGHT_MIN_M: 0.36,
  BLADE_HEIGHT_SPAN_M: 0.24,
  BLADE_WIDTH_M: 0.013,
  BLADE_LEAN_M: 0.13,
  STEMS: 3,
  STEM_HEIGHT_MIN_M: 0.56,
  STEM_HEIGHT_SPAN_M: 0.26,
  STEM_WIDTH_M: 0.006,
  STEM_LEAN_M: 0.09,
  HEAD_GRAINS: 4,
  HEAD_START: 0.8,
  GRAIN_LENGTH_M: 0.034,
  GRAIN_WIDTH_M: 0.011,
  GRAIN_PITCH: 1.15,
  SEED: 600,
} as const;

const BROADLEAF = {
  LOW_LEAVES: 4,
  LOW_LEAF: [0.15, 0.05, 0.05, 0.03] as const,
  UPRIGHT_LEAVES: 4,
  UPRIGHT_LENGTH_M: 0.24,
  UPRIGHT_WIDTH_M: 0.07,
  UPRIGHT_ARCH_M: 0.2,
  UPRIGHT_DROOP_M: 0.07,
  SEED: 640,
} as const;

const HERB_SCATTER = {
  SINK_M: 0.015,
  SEED_GRASS_SHARE: 0.16,
  BROADLEAF_SHARE: 0.18,
  COLONY_CELL_M: 9,
  COLONY_START: 0.3,
  COLONY_GAIN: 2.4,
  SCALE_MIN: 0.8,
  SCALE_SPAN: 0.5,
  SEED_GRASS_SALT: 610,
  BROADLEAF_SALT: 650,
} as const;

/** Verde-dourado, palha, oliva e bronze (capim-vermelho), puxados pela tinta da espiga. */
const SEED_GRASS_TINTS: readonly Rgb[] = [
  [1.12, 1.04, 0.62],
  [1.3, 0.98, 0.52],
  [0.95, 0.92, 0.6],
  [1.15, 0.8, 0.62],
];
/** Verde-escuro, verde vivo, verde-amarelado e avermelhado (como a azedinha). */
const BROADLEAF_TINTS: readonly Rgb[] = [
  [0.62, 0.86, 0.6],
  [0.82, 1.0, 0.7],
  [1.0, 1.02, 0.62],
  [1.05, 0.7, 0.55],
];

function pushSeedHead(geo: PlantGeometry, base: Vec3, stem: readonly [number, number]): void {
  const [height, yaw] = stem;
  const tipX = base[0] - Math.sin(yaw) * SEED_GRASS.STEM_LEAN_M;
  const tipZ = base[2] + Math.cos(yaw) * SEED_GRASS.STEM_LEAN_M;
  for (let grain = 0; grain < SEED_GRASS.HEAD_GRAINS; grain += 1) {
    const t =
      SEED_GRASS.HEAD_START + (grain / SEED_GRASS.HEAD_GRAINS) * (1 - SEED_GRASS.HEAD_START);
    const bend = t * t;
    pushSculptedPetal(
      geo,
      [base[0] + (tipX - base[0]) * bend, height * t, base[2] + (tipZ - base[2]) * bend],
      {
        yaw: yaw + grain * 2.1,
        pitch: SEED_GRASS.GRAIN_PITCH,
        length: SEED_GRASS.GRAIN_LENGTH_M,
        width: SEED_GRASS.GRAIN_WIDTH_M,
        cup: 0.004,
        paint: PLANT_PAINT.TINT,
      },
    );
  }
}

export function seedGrassGeometry(): PlantGeometry {
  const geo = emptyPlantGeometry();
  for (let i = 0; i < SEED_GRASS.BLADES; i += 1) {
    const yaw = seededUnit(SEED_GRASS.SEED + i) * Math.PI * 2;
    const reach = 0.02 + seededUnit(SEED_GRASS.SEED + 10 + i) * 0.06;
    pushArchedBlade(
      geo,
      [Math.cos(yaw) * reach, 0, Math.sin(yaw) * reach],
      [
        SEED_GRASS.BLADE_HEIGHT_MIN_M +
          seededUnit(SEED_GRASS.SEED + 20 + i) * SEED_GRASS.BLADE_HEIGHT_SPAN_M,
        SEED_GRASS.BLADE_WIDTH_M,
        SEED_GRASS.BLADE_LEAN_M,
      ],
      yaw + Math.PI / 2,
      2,
    );
  }
  for (let i = 0; i < SEED_GRASS.STEMS; i += 1) {
    const yaw = (i / SEED_GRASS.STEMS) * Math.PI * 2 + seededUnit(SEED_GRASS.SEED + 30 + i);
    const height =
      SEED_GRASS.STEM_HEIGHT_MIN_M +
      seededUnit(SEED_GRASS.SEED + 40 + i) * SEED_GRASS.STEM_HEIGHT_SPAN_M;
    const base: Vec3 = [Math.cos(yaw) * 0.015, 0, Math.sin(yaw) * 0.015];
    pushArchedBlade(geo, base, [height, SEED_GRASS.STEM_WIDTH_M, SEED_GRASS.STEM_LEAN_M], yaw, 2);
    pushSeedHead(geo, base, [height, yaw]);
  }
  return geo;
}

export function broadleafGeometry(): PlantGeometry {
  const geo = emptyPlantGeometry();
  pushRosette(geo, BROADLEAF.LOW_LEAVES, BROADLEAF.LOW_LEAF, BROADLEAF.SEED);
  for (let i = 0; i < BROADLEAF.UPRIGHT_LEAVES; i += 1) {
    const yaw =
      (i / BROADLEAF.UPRIGHT_LEAVES) * Math.PI * 2 +
      0.4 +
      seededUnit(BROADLEAF.SEED + 10 + i) * 0.5;
    const scale = 0.8 + seededUnit(BROADLEAF.SEED + 20 + i) * 0.4;
    pushCurvedLeaf(geo, [0, 0.01, 0], {
      yaw,
      length: BROADLEAF.UPRIGHT_LENGTH_M * scale,
      width: BROADLEAF.UPRIGHT_WIDTH_M * scale,
      arch: BROADLEAF.UPRIGHT_ARCH_M * scale,
      droop: BROADLEAF.UPRIGHT_DROOP_M,
      paint: PLANT_PAINT.LEAF,
    });
  }
  return geo;
}

/** Colônias de ~9 m: as ervas aparecem em grupos e somem entre eles. */
function colonyAt(x: number, z: number, salt: number): number {
  const value = valueNoise(x, z, HERB_SCATTER.COLONY_CELL_M, salt + 5);
  return Math.min(1, Math.max(0, (value - HERB_SCATTER.COLONY_START) * HERB_SCATTER.COLONY_GAIN));
}

function scatterHerbLayer(
  cell: CellContext,
  out: BatchWriter,
  [perM2, salt, tints]: readonly [number, number, readonly Rgb[]],
  share: number,
): void {
  const count = cellCount(cell, perM2, share * colonyAt(cell.cx, cell.cz, salt));
  for (let i = 0; i < count; i += 1) {
    const spot = jitter(cell, i, salt, count);
    if (!spot) continue;
    const [x, z] = spot;
    const scale = HERB_SCATTER.SCALE_MIN + coverNoise(x, z, salt + 1) * HERB_SCATTER.SCALE_SPAN;
    out.add(
      x,
      cell.grid.at(x, z) - HERB_SCATTER.SINK_M,
      z,
      coverNoise(x + 0.4, z - 0.1, i + salt + 2) * Math.PI * 2,
      scale,
      scale * clumpHeightFactor(x, z, salt),
    );
    const [r, g, b] = herbTint(x, z, tints, salt + 3);
    out.tint(r, g, b, 1);
  }
}

/** Capim com espiga gosta do seco; a erva de folha larga, do úmido e da sombra da mata. */
export function scatterGroundHerbs(
  cell: CellContext,
  seedGrass: BatchWriter,
  broadleaf: BatchWriter,
): void {
  const perM2 = cell.profile.weedsPerM2;
  if (perM2 <= 0) return;
  const { lush, dry, forest, bare, soil } = cell.cover;
  const green = soil > 0 ? Math.min(1, (lush + dry) / soil) : 0;
  const drySide = Math.min(1, lush * 0.45 + dry * 1.3 + bare * green * 0.4);
  const wetSide = Math.min(1, lush * 0.85 + Math.min(1, forest) * 0.6 * green);
  scatterHerbLayer(
    cell,
    seedGrass,
    [perM2 * HERB_SCATTER.SEED_GRASS_SHARE, HERB_SCATTER.SEED_GRASS_SALT, SEED_GRASS_TINTS],
    drySide,
  );
  scatterHerbLayer(
    cell,
    broadleaf,
    [perM2 * HERB_SCATTER.BROADLEAF_SHARE, HERB_SCATTER.BROADLEAF_SALT, BROADLEAF_TINTS],
    wetSide,
  );
}
