import {
  type InstanceBatch,
  TINT_FLOATS,
  TRANSFORM_FLOATS,
} from '../services/world-grass-batch.model';

/**
 * Um tufo de grama ou flor na placa, em 24 bytes: giro e tamanho em inteiros de 16 bits, lugar em
 * três números e cor em 4 bytes. O mesmo registro é o que a malha lê, sem matriz (que ocupava 80).
 */
export const GPU_CLUMP = {
  WORDS: 6,
  BYTES: 24,
  /** O tamanho no chão vai até 2 e o de altura até 4. */
  SPREAD_MAX: 2,
  LIFT_MAX: 4,
  /** A cor passa um pouco de 1; a espécie da flor vai no quarto byte. */
  TINT_MAX: 2,
  EMPTY: 0x7fff,
  /** Quantos tufos a placa olha de uma vez; cada ladrilho ocupa blocos inteiros. */
  BLOCK: 128,
} as const;

const SNORM = 32_767;
const BYTE = 255;

export interface ClumpLayer {
  readonly batch: InstanceBatch;
  /** Tipo do tufo na tabela da placa; nas flores depende da espécie, que vem na cor. */
  readonly kindOf: (species: number) => number;
  readonly flower: boolean;
}

export interface PackedClumps {
  readonly words: Uint32Array<ArrayBuffer>;
  readonly count: number;
  readonly center: readonly [number, number, number];
  readonly radius: number;
  /** Menor e maior altura de cada tipo. */
  readonly lifts: ReadonlyMap<number, { minScale: number; maxScale: number }>;
}

function snorm(value: number, max: number): number {
  const share = Math.min(1, Math.max(-1, value / max));
  return Math.round(share * SNORM) & 0xffff;
}

function byte(value: number, max: number): number {
  return Math.round(Math.min(1, Math.max(0, value / max)) * BYTE);
}

/** Quantos registros um ladrilho ocupa: blocos inteiros, que é o que a placa percorre. */
export function clumpBlocks(count: number): number {
  return Math.ceil(count / GPU_CLUMP.BLOCK);
}

class ClumpPacker {
  private readonly floats: Float32Array;
  private at = 0;
  private readonly min = [Infinity, Infinity, Infinity];
  private readonly max = [-Infinity, -Infinity, -Infinity];
  readonly lifts = new Map<number, { minScale: number; maxScale: number }>();

  constructor(private readonly words: Uint32Array<ArrayBuffer>) {
    this.floats = new Float32Array(words.buffer);
  }

  add(layer: ClumpLayer): void {
    const { transforms, tints, count } = layer.batch;
    for (let i = 0; i < count; i += 1) {
      const t = i * TRANSFORM_FLOATS;
      const c = i * TINT_FLOATS;
      const lift = transforms[t + 2] ?? 0;
      const species = layer.flower ? Math.round(tints[c + 3] ?? 0) : 0;
      const kind = layer.kindOf(species);
      const alpha = layer.flower
        ? byte(species, BYTE)
        : byte(tints[c + 3] ?? 0, GPU_CLUMP.TINT_MAX);
      const { words, floats, at } = this;
      words[at] =
        (snorm(transforms[t] ?? 0, GPU_CLUMP.SPREAD_MAX) |
          (snorm(transforms[t + 1] ?? 0, GPU_CLUMP.SPREAD_MAX) << 16)) >>>
        0;
      words[at + 1] = (snorm(lift, GPU_CLUMP.LIFT_MAX) | (kind << 16)) >>> 0;
      this.place(transforms, t + 3);
      floats.set(transforms.subarray(t + 3, t + 6), at + 2);
      words[at + 5] =
        (byte(tints[c] ?? 0, GPU_CLUMP.TINT_MAX) |
          (byte(tints[c + 1] ?? 0, GPU_CLUMP.TINT_MAX) << 8) |
          (byte(tints[c + 2] ?? 0, GPU_CLUMP.TINT_MAX) << 16) |
          (alpha << 24)) >>>
        0;
      this.widen(kind, lift);
      this.at += GPU_CLUMP.WORDS;
    }
  }

  bounds(): { readonly center: readonly [number, number, number]; readonly radius: number } {
    const [x0 = 0, y0 = 0, z0 = 0] = this.min;
    const [x1 = 0, y1 = 0, z1 = 0] = this.max;
    return {
      center: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
      radius: Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2,
    };
  }

  private place(transforms: Float32Array, at: number): void {
    for (let axis = 0; axis < 3; axis += 1) {
      const value = transforms[at + axis] ?? 0;
      if (value < (this.min[axis] ?? value)) this.min[axis] = value;
      if (value > (this.max[axis] ?? value)) this.max[axis] = value;
    }
  }

  private widen(kind: number, lift: number): void {
    const span = this.lifts.get(kind);
    if (!span) {
      this.lifts.set(kind, { minScale: lift, maxScale: lift });
      return;
    }
    if (lift < span.minScale) span.minScale = lift;
    if (lift > span.maxScale) span.maxScale = lift;
  }
}

/** Todas as camadas de um ladrilho num trecho só; o resto do último bloco fica vazio. */
export function packClumps(layers: readonly ClumpLayer[]): PackedClumps {
  const count = layers.reduce((sum, { batch }) => sum + batch.count, 0);
  const slots = clumpBlocks(count) * GPU_CLUMP.BLOCK;
  const words = new Uint32Array(slots * GPU_CLUMP.WORDS);
  const packer = new ClumpPacker(words);
  for (const layer of layers) packer.add(layer);
  for (let i = count; i < slots; i += 1) words[i * GPU_CLUMP.WORDS + 1] = GPU_CLUMP.EMPTY << 16;
  return { words, count, lifts: packer.lifts, ...packer.bounds() };
}
