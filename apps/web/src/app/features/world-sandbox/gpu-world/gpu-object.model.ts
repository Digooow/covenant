import { treeRoll } from '../services/world-scenery-detail.model';

/**
 * Um objeto do mundo na lista da placa: lugar, tamanho, giro e modelo em 32 bytes
 * (`vec4 lugar+tamanho`, `cos`, `sin`, modelo em inteiro e o sorteio que espalha as trocas).
 */
export const GPU_OBJECT = {
  FLOATS: 8,
  BYTES: 32,
  MODEL_FIELD: 6,
  /** Modelo de um lugar vazio ou de um objeto cortado: a placa pula. */
  NONE: 0xffff_ffff,
} as const;

export interface GpuObjectInput {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly yawRad: number;
  readonly model: number;
}

export interface GpuObjectRecords {
  readonly floats: Float32Array<ArrayBuffer>;
  readonly ints: Uint32Array<ArrayBuffer>;
}

export function createObjectRecords(count: number): GpuObjectRecords {
  const buffer = new ArrayBuffer(count * GPU_OBJECT.BYTES);
  return { floats: new Float32Array(buffer), ints: new Uint32Array(buffer) };
}

export function writeObjectRecord(
  records: GpuObjectRecords,
  index: number,
  object: GpuObjectInput,
): void {
  const at = index * GPU_OBJECT.FLOATS;
  const { floats, ints } = records;
  floats[at] = object.x;
  floats[at + 1] = object.y;
  floats[at + 2] = object.z;
  floats[at + 3] = object.scale;
  floats[at + 4] = Math.cos(object.yawRad);
  floats[at + 5] = Math.sin(object.yawRad);
  ints[at + GPU_OBJECT.MODEL_FIELD] = object.model;
  floats[at + 7] = treeRoll(object.x, object.z);
}

/** Lugares vazios, para soltar o trecho de um pedaço que saiu. */
export function emptyObjectRecords(count: number): Uint32Array<ArrayBuffer> {
  return new Uint32Array(count * GPU_OBJECT.FLOATS).fill(GPU_OBJECT.NONE);
}

export interface ObjectRange {
  readonly start: number;
  readonly count: number;
}

/** Trechos livres da lista da placa: o primeiro que cabe, e vizinhos livres viram um só. */
export class ObjectRangeAllocator {
  private free: ObjectRange[];
  private highWater = 0;

  constructor(private limit: number) {
    this.free = [{ start: 0, count: limit }];
  }

  get capacity(): number {
    return this.limit;
  }

  /** Até onde já se escreveu: a placa não olha além disso. */
  get used(): number {
    return this.highWater;
  }

  take(count: number): ObjectRange | null {
    const at = this.free.findIndex((range) => range.count >= count);
    const range = this.free[at];
    if (!range) return null;
    if (range.count === count) this.free.splice(at, 1);
    else this.free[at] = { start: range.start + count, count: range.count - count };
    this.highWater = Math.max(this.highWater, range.start + count);
    return { start: range.start, count };
  }

  release(range: ObjectRange): void {
    if (range.count === 0) return;
    const after = this.free.findIndex((other) => other.start > range.start);
    const at = after < 0 ? this.free.length : after;
    this.free.splice(at, 0, range);
    this.mergeAround(at);
    const last = this.free.at(-1) ?? { start: 0, count: 0 };
    if (last.start + last.count === this.limit) {
      this.highWater = Math.min(this.highWater, last.start);
    }
  }

  grow(limit: number): void {
    const added = { start: this.limit, count: limit - this.limit };
    this.limit = limit;
    this.free.push(added);
    this.mergeAround(this.free.length - 1);
  }

  private mergeAround(at: number): void {
    for (const left of [at, at - 1]) {
      const first = this.free[left];
      const second = this.free[left + 1];
      if (!first || second?.start !== first.start + first.count) continue;
      this.free.splice(left, 2, { start: first.start, count: first.count + second.count });
    }
  }
}
