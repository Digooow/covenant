import type { FarImpostorBatch } from '../services/world-horizon-forest.model';

/** Mapa de sombra das árvores visto de cima: um pixel cobre `SPAN_M / SIZE` metros. */
export const TREE_SHADE = {
  SIZE: 2048,
  SPAN_M: 4_096,
  /** O mapa anda em passos inteiros com o herói e só é refeito depois deste tanto. */
  STEP_M: 512,
  /** Sol baixo alonga a sombra até aqui (metros por metro de altura). */
  MAX_STRETCH: 2.2,
  CANOPY_CENTER: 0.6,
  RADIUS_SHARE: 0.5,
  FULL: 235,
} as const;

export interface ShadeWindow {
  readonly minX: number;
  readonly minZ: number;
}

export interface SunCast {
  /** Quanto a sombra anda no chão por metro de altura. */
  readonly x: number;
  readonly z: number;
}

export function shadeWindowAt(x: number, z: number): ShadeWindow {
  const snap = (value: number) => Math.round(value / TREE_SHADE.STEP_M) * TREE_SHADE.STEP_M;
  return { minX: snap(x) - TREE_SHADE.SPAN_M / 2, minZ: snap(z) - TREE_SHADE.SPAN_M / 2 };
}

/** `direction` é para onde a luz vai (y negativo de dia). */
export function sunCastOf(direction: { x: number; y: number; z: number }): SunCast {
  const down = Math.max(-direction.y, 0.05);
  const flat = Math.hypot(direction.x, direction.z);
  const stretch = Math.min(TREE_SHADE.MAX_STRETCH, flat / down);
  const unit = flat > 0 ? stretch / flat : 0;
  return { x: direction.x * unit, z: direction.z * unit };
}

function stampDisc(
  map: Uint8Array,
  centerX: number,
  centerZ: number,
  radius: number,
  cast: SunCast,
): void {
  const size = TREE_SHADE.SIZE;
  const stretch = 1 + Math.hypot(cast.x, cast.z) * 0.35;
  const length = Math.hypot(cast.x, cast.z) || 1;
  const [ux, uz] = [cast.x / length, cast.z / length];
  const reach = radius * stretch;
  const fromX = Math.max(0, Math.floor(centerX - reach));
  const toX = Math.min(size - 1, Math.ceil(centerX + reach));
  const fromZ = Math.max(0, Math.floor(centerZ - reach));
  const toZ = Math.min(size - 1, Math.ceil(centerZ + reach));
  for (let row = fromZ; row <= toZ; row += 1) {
    for (let col = fromX; col <= toX; col += 1) {
      const dx = col + 0.5 - centerX;
      const dz = row + 0.5 - centerZ;
      const along = (dx * ux + dz * uz) / stretch;
      const across = dz * ux - dx * uz;
      const edge = 1 - Math.hypot(along, across) / radius;
      if (edge <= 0) continue;
      const at = row * size + col;
      const value = Math.min(1, edge * 3) * TREE_SHADE.FULL;
      if (value > (map[at] ?? 0)) map[at] = value;
    }
  }
}

/** Sombra que ainda pode entrar no mapa vindo de fora dele (árvore alta com sol baixo). */
const CAST_MARGIN_M = 120;

function touchesWindow(
  area: ShadeWindow,
  { min, max }: Pick<FarImpostorBatch, 'min' | 'max'>,
): boolean {
  const reach = TREE_SHADE.SPAN_M + CAST_MARGIN_M;
  return (
    max[0] > area.minX - CAST_MARGIN_M &&
    max[2] > area.minZ - CAST_MARGIN_M &&
    min[0] < area.minX + reach &&
    min[2] < area.minZ + reach
  );
}

/** Carimba a sombra de cada árvore do lote no mapa. */
export function stampTreeShade(
  map: Uint8Array,
  area: ShadeWindow,
  batch: Pick<FarImpostorBatch, 'matrices' | 'count' | 'min' | 'max'>,
  cast: SunCast,
): void {
  if (!touchesWindow(area, batch)) return;
  const perMetre = TREE_SHADE.SIZE / TREE_SHADE.SPAN_M;
  const m = batch.matrices;
  for (let index = 0; index < batch.count; index += 1) {
    const o = index * 16;
    const width = Math.hypot(m[o] ?? 0, m[o + 2] ?? 0);
    const lift = (m[o + 5] ?? 0) * TREE_SHADE.CANOPY_CENTER;
    const x = ((m[o + 12] ?? 0) + cast.x * lift - area.minX) * perMetre;
    const z = ((m[o + 14] ?? 0) + cast.z * lift - area.minZ) * perMetre;
    const radius = Math.max(1, width * TREE_SHADE.RADIUS_SHARE * perMetre);
    if (x < -radius || z < -radius) continue;
    if (x > TREE_SHADE.SIZE + radius || z > TREE_SHADE.SIZE + radius) continue;
    stampDisc(map, x, z, radius, cast);
  }
}
