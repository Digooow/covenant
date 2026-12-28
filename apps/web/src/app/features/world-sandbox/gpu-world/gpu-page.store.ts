import {
  GPU_OBJECT,
  type GpuObjectInput,
  ObjectRangeAllocator,
  createObjectRecords,
  emptyObjectRecords,
  writeObjectRecord,
} from './gpu-object.model';

/** Quem guarda os objetos na placa. */
export interface GpuObjectWriter {
  readonly writeObjects: (
    start: number,
    data: Uint32Array<ArrayBuffer> | Float32Array<ArrayBuffer>,
  ) => void;
  readonly writeModel: (index: number, model: number) => void;
  readonly grow: (capacity: number) => void;
}

/** Um pedaço do mundo na lista da placa: o trecho dele, a caixa e os modelos que ele tem. */
export interface GpuPage {
  readonly start: number;
  readonly count: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly centerZ: number;
  /** Raio que contém o pé de todos os objetos da página. */
  readonly radius: number;
  readonly models: readonly number[];
}

export interface ScaleSpan {
  minScale: number;
  maxScale: number;
}

const GROWTH = 1.5;

function pageOf(start: number, objects: readonly GpuObjectInput[]): GpuPage {
  const min = [Infinity, Infinity, Infinity] as [number, number, number];
  const max = [-Infinity, -Infinity, -Infinity] as [number, number, number];
  const models = new Set<number>();
  for (const { x, y, z, model } of objects) {
    for (const [axis, value] of [x, y, z].entries()) {
      min[axis] = Math.min(min[axis] ?? value, value);
      max[axis] = Math.max(max[axis] ?? value, value);
    }
    if (model !== GPU_OBJECT.NONE) models.add(model);
  }
  return {
    start,
    count: objects.length,
    centerX: (min[0] + max[0]) / 2,
    centerY: (min[1] + max[1]) / 2,
    centerZ: (min[2] + max[2]) / 2,
    radius: Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2,
    models: [...models],
  };
}

/** Objetos do mundo por página (pedaço do mundo): entram, saem e mudam sem refazer as outras. */
export class GpuPageStore {
  private readonly pages = new Map<string, GpuPage>();
  private readonly spans = new Map<number, ScaleSpan>();
  private readonly ranges: ObjectRangeAllocator;

  constructor(
    private readonly writer: GpuObjectWriter,
    capacity: number,
  ) {
    this.ranges = new ObjectRangeAllocator(capacity);
  }

  /** Até onde a placa precisa olhar a lista. */
  get used(): number {
    return this.ranges.used;
  }

  /** Menor e maior tamanho já visto de cada modelo. */
  get scales(): ReadonlyMap<number, ScaleSpan> {
    return this.spans;
  }

  list(): Iterable<GpuPage> {
    return this.pages.values();
  }

  put(id: string, objects: readonly GpuObjectInput[]): void {
    this.remove(id);
    if (objects.length === 0) return;
    const { start } = this.takeRange(objects.length);
    const records = createObjectRecords(objects.length);
    for (const [index, object] of objects.entries()) {
      writeObjectRecord(records, index, object);
      this.widenSpan(object);
    }
    this.writer.writeObjects(start, records.ints);
    this.pages.set(id, pageOf(start, objects));
  }

  remove(id: string): void {
    const page = this.pages.get(id);
    if (!page) return;
    this.pages.delete(id);
    this.writer.writeObjects(page.start, emptyObjectRecords(page.count));
    this.ranges.release(page);
  }

  /** Um objeto só: cortado (`null`) ou de volta com o modelo dele. */
  setModel(id: string, index: number, model: number | null): void {
    const page = this.pages.get(id);
    if (!page || index < 0 || index >= page.count) return;
    this.writer.writeModel(page.start + index, model ?? GPU_OBJECT.NONE);
  }

  private takeRange(count: number): { readonly start: number } {
    const free = this.ranges.take(count);
    if (free) return free;
    const wanted = Math.ceil(Math.max(this.ranges.capacity * GROWTH, this.ranges.capacity + count));
    this.writer.grow(wanted);
    this.ranges.grow(wanted);
    const grown = this.ranges.take(count);
    if (!grown) throw new Error('Lista de objetos da placa sem espaço.');
    return grown;
  }

  private widenSpan({ model, scale }: GpuObjectInput): void {
    const span = this.spans.get(model);
    if (!span) {
      this.spans.set(model, { minScale: scale, maxScale: scale });
      return;
    }
    span.minScale = Math.min(span.minScale, scale);
    span.maxScale = Math.max(span.maxScale, scale);
  }
}
