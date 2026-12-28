const MIN_FLOAT_CAPACITY = 64;

/** Buffer `Float32Array` expansível que evita *boxing* de `number[]` em geradores e batchers. */
export class GrowableFloat32 {
  private buffer: Float32Array;
  private cursor = 0;

  constructor(initialCapacity = MIN_FLOAT_CAPACITY) {
    this.buffer = new Float32Array(Math.max(MIN_FLOAT_CAPACITY, initialCapacity));
  }

  get length(): number {
    return this.cursor;
  }

  push4(a: number, b: number, c: number, d: number): void {
    this.ensure(4);
    const out = this.buffer;
    const i = this.cursor;
    out[i] = a;
    out[i + 1] = b;
    out[i + 2] = c;
    out[i + 3] = d;
    this.cursor = i + 4;
  }

  push1(value: number): void {
    this.ensure(1);
    this.buffer[this.cursor] = value;
    this.cursor += 1;
  }

  push2(a: number, b: number): void {
    this.ensure(2);
    const out = this.buffer;
    const i = this.cursor;
    out[i] = a;
    out[i + 1] = b;
    this.cursor = i + 2;
  }

  pushTransformY(
    x: number,
    y: number,
    z: number,
    c: number,
    s: number,
    scaleXZ: number,
    scaleY: number,
  ): void {
    this.ensure(16);
    const out = this.buffer;
    const i = this.cursor;
    out[i] = scaleXZ * c;
    out[i + 1] = 0;
    out[i + 2] = -scaleXZ * s;
    out[i + 3] = 0;
    out[i + 4] = 0;
    out[i + 5] = scaleY;
    out[i + 6] = 0;
    out[i + 7] = 0;
    out[i + 8] = scaleXZ * s;
    out[i + 9] = 0;
    out[i + 10] = scaleXZ * c;
    out[i + 11] = 0;
    out[i + 12] = x;
    out[i + 13] = y;
    out[i + 14] = z;
    out[i + 15] = 1;
    this.cursor = i + 16;
  }

  /** Vista direta sem alocação dos floats já escritos (uso síncrono antes de novo `push`). */
  subarray(): Float32Array {
    return this.buffer.subarray(0, this.cursor);
  }

  /** Retorna um `Float32Array` de tamanho exato (seguro para `Transferable` e GPU). */
  toExactFloat32Array(): Float32Array {
    if (this.cursor === 0) return new Float32Array(0);
    return this.cursor === this.buffer.length ? this.buffer : this.buffer.slice(0, this.cursor);
  }

  private ensure(extra: number): void {
    const needed = this.cursor + extra;
    if (needed <= this.buffer.length) return;
    let nextCap = this.buffer.length * 2;
    while (nextCap < needed) nextCap *= 2;
    const next = new Float32Array(nextCap);
    next.set(this.buffer.subarray(0, this.cursor));
    this.buffer = next;
  }
}
