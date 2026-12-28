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
import { toNum4 } from './world-data-tuple.util';
import { type BatchWriter, type CellContext, cellCount, jitter } from './world-grass-batch.model';
import { coverNoise, dryShareOf } from './world-ground-cover.model';
import { PLANT_PAINT } from './world-flower-species.model';
import plantData from './world-ground-plants.data.json';
import { GRASS_PALETTES, type Rgb, clumpHeightFactor, herbTint } from './world-grass-variety.model';

const { CLOVER, WEED, LAWN_MAT, WEED_SCATTER } = plantData;

/**
 * Matinhos rasteiros que forram o chão entre os tufos de grama: uma touceira de trevo e uma
 * folhagem baixa (roseta de folhas largas, raminhos finos e uma florzinha). São baixos e largos,
 * então tampam o chão principalmente quando a câmera olha de cima, onde a lâmina fina não cobre.
 */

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
  pushRosette(geo, WEED.ROSETTE_LEAVES, toNum4(WEED.ROSETTE), WEED.SEED);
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
    out.tint(r, g, b, 1 + dryShareOf(cell.cover));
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
  scatterWeedLayer(cell, clover, [
    perM2 * cloverShare,
    WEED_SCATTER.CLOVER_SALT,
    GRASS_PALETTES.clover,
  ]);
  scatterWeedLayer(cell, weeds, [
    perM2 * (1 - cloverShare),
    WEED_SCATTER.WEED_SALT,
    GRASS_PALETTES.weeds,
  ]);
}

/** Forra o chão com a grama rasteira, mais densa que os tufos, para fechar os buracos entre eles. */
export function scatterLawnMat(cell: CellContext, mat: BatchWriter): void {
  const perM2 = cell.profile.lowPerM2 * LAWN_MAT.PER_LOW_M2;
  if (perM2 <= 0) return;
  scatterWeedLayer(cell, mat, [perM2, LAWN_MAT.SALT, GRASS_PALETTES.lawnMat]);
}
