import {
  type PlantGeometry,
  type Vec3,
  emptyPlantGeometry,
  pushArchedBlade,
  pushCurvedLeaf,
  pushDomedDisk,
  pushRosette,
  seededUnit,
} from './world-botanical-primitives.model';
import { type BatchWriter, type CellContext, cellCount, jitter } from './world-grass-batch.model';
import { coverNoise } from './world-ground-cover.model';
import { PLANT_PAINT } from './world-flower-species.model';
import { type Rgb, clumpHeightFactor, herbTint } from './world-grass-variety.model';

/**
 * Matinhos rasteiros que forram o chão entre os tufos de grama: uma touceira de trevo e uma
 * folhagem baixa (roseta de folhas largas, raminhos finos e uma florzinha). São baixos e largos,
 * então tampam o chão principalmente quando a câmera olha de cima, onde a lâmina fina não cobre.
 */

const CLOVER = {
  HUBS: 7,
  LEAFLETS: 3,
  REACH_MIN_M: 0.05,
  REACH_SPAN_M: 0.17,
  LIFT_MIN_M: 0.025,
  LIFT_SPAN_M: 0.045,
  LEAF_LENGTH_M: 0.068,
  LEAF_WIDTH_M: 0.042,
  LEAF_ARCH_M: 0.014,
  LEAF_DROOP_M: 0.018,
  SEED: 500,
} as const;

const WEED = {
  ROSETTE_LEAVES: 5,
  ROSETTE: [0.17, 0.05, 0.035, 0.03] as const,
  SPRIGS: 3,
  SPRIG_HEIGHT_MIN_M: 0.09,
  SPRIG_HEIGHT_SPAN_M: 0.07,
  SPRIG_WIDTH_M: 0.011,
  SPRIG_BASE_M: 0.03,
  SPRIG_LEAN_M: 0.05,
  FLORET_RADIUS_M: 0.014,
  FLORET_HEIGHT_M: 0.008,
  SEED: 540,
} as const;

/** Grama rasteira bem baixa e larga que forra o chão por baixo dos tufos. */
const LAWN_MAT = { PER_LOW_M2: 2.4, SALT: 270 } as const;

const WEED_SCATTER = {
  SINK_M: 0.015,
  PATCH_M: 3,
  CLOVER_SHARE: 0.6,
  PATCH_SWING: 0.8,
  SCALE_MIN: 0.8,
  SCALE_SPAN: 0.55,
  DRY_FADE: 0.6,
  CLOVER_SALT: 210,
  WEED_SALT: 240,
} as const;

/** Trevo verde, verde-escuro e, em manchas raras, bronze-avermelhado. */
const CLOVER_TINTS: readonly Rgb[] = [
  [0.78, 1.02, 0.86],
  [0.62, 0.86, 0.7],
  [0.78, 1.02, 0.86],
  [0.98, 0.78, 0.68],
];
/** Tons um pouco mais escuros que os tufos: a camada de baixo lê como sombra do gramado. */
const LAWN_MAT_TINTS: readonly Rgb[] = [
  [0.62, 0.8, 0.6],
  [0.72, 0.88, 0.62],
  [0.86, 0.88, 0.56],
];
/** Folhagem verde-amarelada, oliva e verde vivo. */
const WEED_TINTS: readonly Rgb[] = [
  [1.04, 1.06, 0.78],
  [0.92, 0.9, 0.6],
  [0.84, 1.0, 0.72],
];

export function cloverPatchGeometry(): PlantGeometry {
  const geo = emptyPlantGeometry();
  for (let hub = 0; hub < CLOVER.HUBS; hub += 1) {
    const yaw = (hub / CLOVER.HUBS) * Math.PI * 2 + seededUnit(CLOVER.SEED + hub) * 0.7;
    const reach = CLOVER.REACH_MIN_M + seededUnit(CLOVER.SEED + 10 + hub) * CLOVER.REACH_SPAN_M;
    const lift = CLOVER.LIFT_MIN_M + seededUnit(CLOVER.SEED + 20 + hub) * CLOVER.LIFT_SPAN_M;
    const centre = [Math.cos(yaw) * reach, lift, Math.sin(yaw) * reach] as const;
    const spin = seededUnit(CLOVER.SEED + 30 + hub) * Math.PI;
    for (let leaf = 0; leaf < CLOVER.LEAFLETS; leaf += 1) {
      pushCurvedLeaf(geo, centre, {
        yaw: spin + (leaf / CLOVER.LEAFLETS) * Math.PI * 2,
        length: CLOVER.LEAF_LENGTH_M,
        width: CLOVER.LEAF_WIDTH_M,
        arch: CLOVER.LEAF_ARCH_M,
        droop: CLOVER.LEAF_DROOP_M,
        paint: PLANT_PAINT.LEAF,
      });
    }
  }
  return geo;
}

export function lowWeedGeometry(): PlantGeometry {
  const geo = emptyPlantGeometry();
  pushRosette(geo, WEED.ROSETTE_LEAVES, WEED.ROSETTE, WEED.SEED);
  let floretAt: Vec3 = [0, WEED.SPRIG_HEIGHT_MIN_M, 0];
  for (let i = 0; i < WEED.SPRIGS; i += 1) {
    const yaw = (i / WEED.SPRIGS) * Math.PI * 2 + seededUnit(WEED.SEED + 10 + i);
    const height =
      WEED.SPRIG_HEIGHT_MIN_M + seededUnit(WEED.SEED + 20 + i) * WEED.SPRIG_HEIGHT_SPAN_M;
    const base: Vec3 = [Math.cos(yaw) * WEED.SPRIG_BASE_M, 0, Math.sin(yaw) * WEED.SPRIG_BASE_M];
    pushArchedBlade(geo, base, [height, WEED.SPRIG_WIDTH_M, WEED.SPRIG_LEAN_M], yaw, 2);
    if (i === 0) {
      floretAt = [
        base[0] - Math.sin(yaw) * WEED.SPRIG_LEAN_M,
        height,
        base[2] + Math.cos(yaw) * WEED.SPRIG_LEAN_M,
      ];
    }
  }
  pushDomedDisk(geo, floretAt, {
    radius: WEED.FLORET_RADIUS_M,
    height: WEED.FLORET_HEIGHT_M,
    segments: 5,
    paint: PLANT_PAINT.YELLOW,
  });
  return geo;
}

/** Parcela verde do solo (0 no deserto e na pedreira, 1 no campo). */
function greenShare(cell: CellContext): number {
  const { lush, dry, soil } = cell.cover;
  return soil > 0 ? Math.min(1, (lush + dry) / soil) : 0;
}

function scatterWeedLayer(
  cell: CellContext,
  out: BatchWriter,
  [perM2, salt, tints]: readonly [number, number, readonly Rgb[]],
): void {
  const { cover } = cell;
  const share = Math.min(
    1,
    cover.lush + cover.dry * WEED_SCATTER.DRY_FADE + cover.bare * greenShare(cell),
  );
  const count = cellCount(cell, perM2, share);
  for (let i = 0; i < count; i += 1) {
    const spot = jitter(cell, i, salt, count);
    if (!spot) continue;
    const [x, z] = spot;
    const scale = WEED_SCATTER.SCALE_MIN + coverNoise(x, z, salt + 1) * WEED_SCATTER.SCALE_SPAN;
    out.add(
      x,
      cell.grid.at(x, z) - WEED_SCATTER.SINK_M,
      z,
      coverNoise(x - 0.2, z + 0.6, i + salt + 2) * Math.PI * 2,
      scale,
      scale * clumpHeightFactor(x, z, salt),
    );
    const [r, g, b] = herbTint(x, z, tints, salt + 3);
    out.tint(r, g, b, 1);
  }
}

/**
 * Espalha trevo e folhagem baixa na célula. Manchas de ~3 m alternam entre mais trevo e mais
 * folhagem, para o chão não virar um padrão repetido; o total por m² segue o perfil do tier.
 */
export function scatterGroundWeeds(
  cell: CellContext,
  clover: BatchWriter,
  weeds: BatchWriter,
): void {
  const perM2 = cell.profile.weedsPerM2;
  if (perM2 <= 0) return;
  const patch = coverNoise(
    Math.floor(cell.cx / WEED_SCATTER.PATCH_M),
    Math.floor(cell.cz / WEED_SCATTER.PATCH_M),
    WEED_SCATTER.CLOVER_SALT,
  );
  const cloverShare = Math.min(
    1,
    Math.max(0, WEED_SCATTER.CLOVER_SHARE + (patch - 0.5) * WEED_SCATTER.PATCH_SWING),
  );
  scatterWeedLayer(cell, clover, [perM2 * cloverShare, WEED_SCATTER.CLOVER_SALT, CLOVER_TINTS]);
  scatterWeedLayer(cell, weeds, [perM2 * (1 - cloverShare), WEED_SCATTER.WEED_SALT, WEED_TINTS]);
}

/** Forra o chão com a grama rasteira, mais densa que os tufos, para fechar os buracos entre eles. */
export function scatterLawnMat(cell: CellContext, mat: BatchWriter): void {
  const perM2 = cell.profile.lowPerM2 * LAWN_MAT.PER_LOW_M2;
  if (perM2 <= 0) return;
  scatterWeedLayer(cell, mat, [perM2, LAWN_MAT.SALT, LAWN_MAT_TINTS]);
}
