import { hexColumnSpacing, hexRowSpacing } from './world-hex-grid';
import type { WorldMapLayout } from './world-map-layout';

/**
 * Lista fixa de objetos de uma região do mundo: o gerador roda uma vez (`npm run
 * world:bake-region`), grava cada árvore, pedra e arbusto, e o servidor vira o dono da lista.
 * Cliente e servidor leem o mesmo arquivo com este módulo, então todo jogador encontra o mesmo
 * objeto na mesma coordenada. O capim baixo continua calculado na hora.
 */
export const WORLD_OBJECT_KINDS = [
  'tree',
  'pine',
  'deadTree',
  'rock',
  'boulder',
  'bush',
  'cactus',
] as const;
export type WorldObjectKind = (typeof WORLD_OBJECT_KINDS)[number];

/** Tipos que o machado derruba. */
export const CUTTABLE_OBJECT_KINDS: ReadonlySet<WorldObjectKind> = new Set([
  'tree',
  'pine',
  'deadTree',
]);

export interface WorldRegionSpec {
  readonly id: string;
  /** Canto da região, em pedaços do mundo. */
  readonly originCx: number;
  readonly originCz: number;
  readonly chunksX: number;
  readonly chunksZ: number;
}

/**
 * Região de teste: ~2,2 × 1,9 km a ~6 km a nordeste da praça, o lugar mais perto dela com mata
 * fechada, campo florido e capim alto juntos (em volta da praça só há campo e capim).
 */
export const FIXED_REGION: WorldRegionSpec = {
  id: 'bosque-nordeste',
  originCx: 52,
  originCz: 48,
  chunksX: 32,
  chunksZ: 32,
};

/** Suba quando o gerador mudar de propósito e a região precisar ser refeita. */
export const WORLD_GENERATOR_VERSION = 1;

export interface RegionObject {
  readonly id: string;
  readonly kind: WorldObjectKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly yawRad: number;
  readonly variant: number;
}

export type RegionObjectInput = Omit<RegionObject, 'id'>;

export interface RegionChunk {
  readonly cx: number;
  readonly cz: number;
}

export interface RegionObjectsHeader extends WorldRegionSpec {
  readonly mapId: string;
  readonly generatorVersion: number;
  readonly count: number;
}

const FORMAT = {
  MAGIC: 0x31525643,
  PREFIX_BYTES: 8,
  ALIGN: 4,
  POSITION_STEPS: 65_535,
  SCALE_STEPS_PER_UNIT: 4_096,
  U16_MAX: 65_535,
  CENTIMETERS: 100,
} as const;
const TAU = Math.PI * 2;
const OBJECT_ID = /^(-?\d{1,4}):(-?\d{1,4}):(\d{1,4}):(\d{1,4})$/;

interface ChunkFrame {
  readonly sizeX: number;
  readonly sizeZ: number;
}

export function regionChunkFrame(layout: WorldMapLayout): ChunkFrame {
  return {
    sizeX: layout.chunkHexes * hexColumnSpacing(layout.hexRadiusM),
    sizeZ: layout.chunkHexes * hexRowSpacing(layout.hexRadiusM),
  };
}

function align(value: number): number {
  return Math.ceil(value / FORMAT.ALIGN) * FORMAT.ALIGN;
}

/** O centro do hexágono da borda (e o espalhamento) passa do canto do pedaço: folga dos dois lados. */
const CHUNK_MARGIN_M = 8;

function toSteps(value: number, start: number, size: number): number {
  const share = (value - start + CHUNK_MARGIN_M) / (size + CHUNK_MARGIN_M * 2);
  if (share < 0 || share > 1) throw new RangeError(`Objeto fora do pedaço dele: ${value}`);
  return Math.round(share * FORMAT.POSITION_STEPS);
}

function fromSteps(steps: number, start: number, size: number): number {
  return (steps / FORMAT.POSITION_STEPS) * (size + CHUNK_MARGIN_M * 2) - CHUNK_MARGIN_M + start;
}

/** O número do objeto é o lugar dele (pedaço + centímetros), então não muda se outro sumir da lista. */
function objectIdAt(chunk: RegionChunk, frame: ChunkFrame, x: number, z: number): string {
  const dx = Math.round((x - chunk.cx * frame.sizeX + CHUNK_MARGIN_M) * FORMAT.CENTIMETERS);
  const dz = Math.round((z - chunk.cz * frame.sizeZ + CHUNK_MARGIN_M) * FORMAT.CENTIMETERS);
  return `${chunk.cx}:${chunk.cz}:${dx}:${dz}`;
}

export function chunkOfObjectId(id: string): RegionChunk | null {
  const match = OBJECT_ID.exec(id);
  return match ? { cx: Number(match[1]), cz: Number(match[2]) } : null;
}

export function isInsideRegion(region: WorldRegionSpec, chunk: RegionChunk): boolean {
  const col = chunk.cx - region.originCx;
  const row = chunk.cz - region.originCz;
  return col >= 0 && row >= 0 && col < region.chunksX && row < region.chunksZ;
}

function regionChunkIndex(region: WorldRegionSpec, chunk: RegionChunk): number {
  return (chunk.cz - region.originCz) * region.chunksX + chunk.cx - region.originCx;
}

interface RegionColumns {
  readonly offsets: Uint32Array;
  readonly heights: Float32Array;
  readonly xs: Uint16Array;
  readonly zs: Uint16Array;
  readonly scales: Uint16Array;
  readonly yaws: Uint16Array;
  readonly variants: Uint16Array;
  readonly kinds: Uint8Array;
}

/** Colunas alinhadas (32 bits, depois 16, depois 8): o arquivo é lido sem cópia nem laço. */
function columnsOver(buffer: ArrayBuffer, start: number, chunks: number, count: number) {
  let cursor = start;
  const take = (bytes: number) => {
    const at = cursor;
    cursor += bytes;
    return at;
  };
  const u16 = () => new Uint16Array(buffer, take(count * 2), count);
  const columns: RegionColumns = {
    offsets: new Uint32Array(buffer, take((chunks + 1) * 4), chunks + 1),
    heights: new Float32Array(buffer, take(count * 4), count),
    xs: u16(),
    zs: u16(),
    scales: u16(),
    yaws: u16(),
    variants: u16(),
    kinds: new Uint8Array(buffer, take(count), count),
  };
  return { columns, end: cursor };
}

const COLUMN_BYTES_PER_OBJECT = 15;

export function encodeRegionObjects(
  layout: WorldMapLayout,
  region: WorldRegionSpec,
  objectsOf: (chunk: RegionChunk) => readonly RegionObjectInput[],
): Uint8Array {
  const chunks = region.chunksX * region.chunksZ;
  const perChunk = Array.from({ length: chunks }, (_, index) => {
    const chunk = {
      cx: region.originCx + (index % region.chunksX),
      cz: region.originCz + Math.floor(index / region.chunksX),
    };
    return { chunk, objects: objectsOf(chunk) };
  });
  const count = perChunk.reduce((sum, entry) => sum + entry.objects.length, 0);
  const header: RegionObjectsHeader = {
    ...region,
    mapId: layout.mapId,
    generatorVersion: WORLD_GENERATOR_VERSION,
    count,
  };
  const json = new TextEncoder().encode(JSON.stringify(header));
  const start = align(FORMAT.PREFIX_BYTES + json.length);
  const bytes = new Uint8Array(start + (chunks + 1) * 4 + count * COLUMN_BYTES_PER_OBJECT);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, FORMAT.MAGIC, true);
  view.setUint32(4, json.length, true);
  bytes.set(json, FORMAT.PREFIX_BYTES);
  const { columns } = columnsOver(bytes.buffer, start, chunks, count);
  const frame = regionChunkFrame(layout);
  const seen = new Set<string>();
  let at = 0;
  for (const [index, { chunk, objects }] of perChunk.entries()) {
    columns.offsets[index] = at;
    for (const object of objects) {
      writeObject(columns, at, object, { chunk, frame });
      const id = readObject(columns, at, { chunk, frame }).id;
      if (seen.has(id)) throw new Error(`Dois objetos com o mesmo número: ${id}`);
      seen.add(id);
      at += 1;
    }
  }
  columns.offsets[chunks] = at;
  return bytes;
}

interface ObjectPlace {
  readonly chunk: RegionChunk;
  readonly frame: ChunkFrame;
}

function writeObject(
  columns: RegionColumns,
  at: number,
  object: RegionObjectInput,
  { chunk, frame }: ObjectPlace,
): void {
  columns.heights[at] = object.y;
  columns.xs[at] = toSteps(object.x, chunk.cx * frame.sizeX, frame.sizeX);
  columns.zs[at] = toSteps(object.z, chunk.cz * frame.sizeZ, frame.sizeZ);
  columns.scales[at] = Math.min(
    FORMAT.U16_MAX,
    Math.round(object.scale * FORMAT.SCALE_STEPS_PER_UNIT),
  );
  const turn = (((object.yawRad / TAU) % 1) + 1) % 1;
  columns.yaws[at] = Math.round(turn * FORMAT.U16_MAX);
  columns.variants[at] = object.variant;
  columns.kinds[at] = WORLD_OBJECT_KINDS.indexOf(object.kind);
}

function readObject(columns: RegionColumns, at: number, { chunk, frame }: ObjectPlace) {
  const x = fromSteps(columns.xs[at] ?? 0, chunk.cx * frame.sizeX, frame.sizeX);
  const z = fromSteps(columns.zs[at] ?? 0, chunk.cz * frame.sizeZ, frame.sizeZ);
  const object: RegionObject = {
    id: objectIdAt(chunk, frame, x, z),
    kind: WORLD_OBJECT_KINDS[columns.kinds[at] ?? 0] ?? 'tree',
    x,
    y: columns.heights[at] ?? 0,
    z,
    scale: (columns.scales[at] ?? 0) / FORMAT.SCALE_STEPS_PER_UNIT,
    yawRad: ((columns.yaws[at] ?? 0) / FORMAT.U16_MAX) * TAU,
    variant: columns.variants[at] ?? 0,
  };
  return object;
}

export interface RegionObjects {
  readonly header: RegionObjectsHeader;
  readonly inChunk: (chunk: RegionChunk) => readonly RegionObject[];
  readonly byId: (id: string) => RegionObject | null;
  readonly contains: (chunk: RegionChunk) => boolean;
}

function readHeader(bytes: Uint8Array): { header: RegionObjectsHeader; start: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < FORMAT.PREFIX_BYTES || view.getUint32(0, true) !== FORMAT.MAGIC) {
    throw new Error('Arquivo de região inválido.');
  }
  const end = FORMAT.PREFIX_BYTES + view.getUint32(4, true);
  const json = new TextDecoder().decode(bytes.subarray(FORMAT.PREFIX_BYTES, end));
  return { header: JSON.parse(json) as RegionObjectsHeader, start: align(end) };
}

export function decodeRegionObjects(layout: WorldMapLayout, file: Uint8Array): RegionObjects {
  const { header, start } = readHeader(file);
  const chunks = header.chunksX * header.chunksZ;
  const expected = start + (chunks + 1) * 4 + header.count * COLUMN_BYTES_PER_OBJECT;
  if (file.byteLength !== expected) throw new Error('Arquivo de região incompleto.');
  const own = file.slice();
  const { columns } = columnsOver(own.buffer, start, chunks, header.count);
  const frame = regionChunkFrame(layout);
  const cache = new Map<number, readonly RegionObject[]>();
  const inChunk = (chunk: RegionChunk): readonly RegionObject[] => {
    if (!isInsideRegion(header, chunk)) return [];
    const index = regionChunkIndex(header, chunk);
    const cached = cache.get(index);
    if (cached) return cached;
    const from = columns.offsets[index] ?? 0;
    const to = columns.offsets[index + 1] ?? from;
    const objects = Array.from({ length: to - from }, (_, n) =>
      readObject(columns, from + n, { chunk, frame }),
    );
    cache.set(index, objects);
    return objects;
  };
  return {
    header,
    inChunk,
    contains: (chunk) => isInsideRegion(header, chunk),
    byId: (id) => {
      const chunk = chunkOfObjectId(id);
      return (chunk && inChunk(chunk).find((object) => object.id === id)) ?? null;
    },
  };
}
