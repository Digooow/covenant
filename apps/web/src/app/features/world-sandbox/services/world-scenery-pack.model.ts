import { SCENERY_KINDS, type SceneryKind, type SceneryPlacement } from './world-scenery.model';

/** Número de floats por objeto empacado: `[x, y, z, scale, yawRad]`. */
export const PACKED_SCENERY_STRIDE = 5;

const KIND_TO_CODE = new Map<SceneryKind, number>(SCENERY_KINDS.map((kind, idx) => [kind, idx]));

/**
 * Representação SoA transferível (`Transferable`) do cenário de um chunk: evita `structuredClone`
 * e pressão de GC com centenas de milhares de objetos JS entre workers, cache e thread principal.
 */
export interface PackedScenery {
  readonly count: number;
  readonly kinds: Uint8Array;
  readonly floats: Float32Array;
  readonly variants: Uint16Array;
}

export function packScenery(placements: readonly SceneryPlacement[]): PackedScenery {
  const count = placements.length;
  const kinds = new Uint8Array(count);
  const floats = new Float32Array(count * PACKED_SCENERY_STRIDE);
  const variants = new Uint16Array(count);
  for (let i = 0; i < count; i += 1) {
    const p = placements[i];
    if (!p) continue;
    kinds[i] = KIND_TO_CODE.get(p.kind) ?? 0;
    const base = i * PACKED_SCENERY_STRIDE;
    floats[base] = p.x;
    floats[base + 1] = p.y;
    floats[base + 2] = p.z;
    floats[base + 3] = p.scale;
    floats[base + 4] = p.yawRad;
    variants[i] = p.variant;
  }
  return { count, kinds, floats, variants };
}

export function unpackScenery(packed: PackedScenery): SceneryPlacement[] {
  const out: SceneryPlacement[] = [];
  for (let i = 0; i < packed.count; i += 1) {
    const base = i * PACKED_SCENERY_STRIDE;
    const kind = SCENERY_KINDS[packed.kinds[i] ?? 0] ?? SCENERY_KINDS[0];
    out.push({
      kind,
      x: packed.floats[base] ?? 0,
      y: packed.floats[base + 1] ?? 0,
      z: packed.floats[base + 2] ?? 0,
      scale: packed.floats[base + 3] ?? 1,
      yawRad: packed.floats[base + 4] ?? 0,
      variant: packed.variants[i] ?? 0,
    });
  }
  return out;
}

export interface MutableSceneryPlacement {
  kind: SceneryKind;
  x: number;
  y: number;
  z: number;
  scale: number;
  yawRad: number;
  variant: number;
}

export function isPackedScenery(
  value: readonly SceneryPlacement[] | PackedScenery,
): value is PackedScenery {
  return !Array.isArray(value);
}

export function createScratchPlacement(): MutableSceneryPlacement {
  return {
    kind: SCENERY_KINDS[0],
    x: 0,
    y: 0,
    z: 0,
    scale: 1,
    yawRad: 0,
    variant: 0,
  };
}

function readPackedInto(
  packed: PackedScenery,
  index: number,
  target: MutableSceneryPlacement,
): void {
  const base = index * PACKED_SCENERY_STRIDE;
  target.kind = SCENERY_KINDS[packed.kinds[index] ?? 0] ?? SCENERY_KINDS[0];
  target.x = packed.floats[base] ?? 0;
  target.y = packed.floats[base + 1] ?? 0;
  target.z = packed.floats[base + 2] ?? 0;
  target.scale = packed.floats[base + 3] ?? 1;
  target.yawRad = packed.floats[base + 4] ?? 0;
  target.variant = packed.variants[index] ?? 0;
}

/** Percorre o SoA reutilizando um único objeto `scratch` (zero alocações por placement). */
export function forEachPackedPlacement(
  packed: PackedScenery,
  scratch: MutableSceneryPlacement,
  visit: (placement: SceneryPlacement) => void,
): void {
  for (let i = 0; i < packed.count; i += 1) {
    readPackedInto(packed, i, scratch);
    visit(scratch);
  }
}

/** Extrai apenas placements que satisfazem `predicate` (ex.: troncos e sólidos para física). */
export function extractPackedPlacements(
  packed: PackedScenery,
  predicate: (kind: SceneryKind) => boolean,
): SceneryPlacement[] {
  const out: SceneryPlacement[] = [];
  for (let i = 0; i < packed.count; i += 1) {
    const kind = SCENERY_KINDS[packed.kinds[i] ?? 0] ?? SCENERY_KINDS[0];
    if (!predicate(kind)) continue;
    const base = i * PACKED_SCENERY_STRIDE;
    out.push({
      kind,
      x: packed.floats[base] ?? 0,
      y: packed.floats[base + 1] ?? 0,
      z: packed.floats[base + 2] ?? 0,
      scale: packed.floats[base + 3] ?? 1,
      yawRad: packed.floats[base + 4] ?? 0,
      variant: packed.variants[i] ?? 0,
    });
  }
  return out;
}

export function pushPackedSceneryBuffers(packed: PackedScenery, seen: Set<ArrayBuffer>): void {
  seen.add(packed.kinds.buffer as ArrayBuffer);
  seen.add(packed.floats.buffer as ArrayBuffer);
  seen.add(packed.variants.buffer as ArrayBuffer);
}
