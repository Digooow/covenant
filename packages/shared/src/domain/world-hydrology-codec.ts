import type { HydrologyGrid } from './world-hydrology';

export const HYDROLOGY_CODEC = {
  MAGIC: 0x4856_4f43, // 'COVH' little-endian (0x43, 0x4f, 0x56, 0x48)
  VERSION: 1,
  FLAG_PERIODIC: 1,
  HEADER_BYTES: 36,
  CHECKSUM_OFFSET: 32,
  ORIGIN_BYTES: 16,
  BYTES_PER_CELL_ARRAYS: 48,
  LIST_COUNT: 4,
  UINT32_MAX: 0xffff_ffff,
  FNV_OFFSET: 2_166_136_261,
  FNV_PRIME: 16_777_619,
} as const;

const OFF_MAGIC = 0;
const OFF_VERSION = 4;
const OFF_FLAGS = 6;
const OFF_WIDTH = 8;
const OFF_HEIGHT = 12;
const OFF_CELL_SIZE = 16;
const OFF_SEA_LEVEL = 20;
const OFF_RIVER_THRESHOLD = 24;
const OFF_PAYLOAD_LENGTH = 28;
const OFF_CHECKSUM = 32;
const MAGIC_BYTES = [0x43, 0x4f, 0x56, 0x48] as const;

interface BinaryCursor {
  readonly view: DataView;
  offset: number;
}

function hashRange(seed: number, bytes: Uint8Array, start: number, end: number): number {
  let acc = seed >>> 0;
  for (let i = start; i < end; i += 1) {
    acc ^= bytes[i] ?? 0;
    acc = Math.imul(acc, HYDROLOGY_CODEC.FNV_PRIME) >>> 0;
  }
  return acc >>> 0;
}

export function computeHydrologyChecksum(bytes: Uint8Array): number {
  const afterHeader = hashRange(HYDROLOGY_CODEC.FNV_OFFSET, bytes, 0, OFF_CHECKSUM);
  return hashRange(afterHeader, bytes, HYDROLOGY_CODEC.HEADER_BYTES, bytes.byteLength);
}

function assertPositiveUint32(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 1 || value > HYDROLOGY_CODEC.UINT32_MAX) {
    throw new RangeError(`${label} inválido no codec hidrológico.`);
  }
}

function validateGridForEncode(grid: HydrologyGrid): number {
  assertPositiveUint32(grid.width, 'width');
  assertPositiveUint32(grid.height, 'height');
  const cellCount = grid.width * grid.height;
  if (!Number.isSafeInteger(cellCount) || cellCount < 1) {
    throw new RangeError('Dimensões da grade hidrológica excedem limite seguro.');
  }
  if (!Number.isFinite(grid.cellSizeM) || grid.cellSizeM <= 0) {
    throw new RangeError('cellSizeM inválido no codec hidrológico.');
  }
  if (![grid.seaLevelM, grid.originX, grid.originZ].every(Number.isFinite)) {
    throw new RangeError('Parâmetros escalares não finitos no codec hidrológico.');
  }
  assertPositiveUint32(grid.riverThreshold, 'riverThreshold');
  const arrays = [
    grid.originalHeights,
    grid.filledHeights,
    grid.flowTo,
    grid.accumulation,
    grid.riverWidthM,
    grid.flowDirX,
    grid.flowDirZ,
    grid.currentSpeedMps,
    grid.lakeLevelM,
  ];
  if (arrays.some((arr) => arr.length !== cellCount)) {
    throw new RangeError('Campos da grade hidrológica com comprimento inconsistente.');
  }
  return cellCount;
}

type NumericTypedArray = Float64Array | Float32Array | Uint32Array | Int32Array;

function writeValues(
  cursor: BinaryCursor,
  values: NumericTypedArray,
  stride: number,
  put: (view: DataView, offset: number, value: number) => void,
): void {
  for (const value of values) {
    put(cursor.view, cursor.offset, value);
    cursor.offset += stride;
  }
}

function readValues<T extends NumericTypedArray>(
  cursor: BinaryCursor,
  out: T,
  stride: number,
  get: (view: DataView, offset: number) => number,
): T {
  for (let i = 0; i < out.length; i += 1) {
    out[i] = get(cursor.view, cursor.offset);
    cursor.offset += stride;
  }
  return out;
}

const putF64 = (v: DataView, o: number, x: number): void => v.setFloat64(o, x, true);
const putF32 = (v: DataView, o: number, x: number): void => v.setFloat32(o, x, true);
const putU32 = (v: DataView, o: number, x: number): void => v.setUint32(o, x, true);
const putI32 = (v: DataView, o: number, x: number): void => v.setInt32(o, x, true);
const getF64 = (v: DataView, o: number): number => v.getFloat64(o, true);
const getF32 = (v: DataView, o: number): number => v.getFloat32(o, true);
const getU32 = (v: DataView, o: number): number => v.getUint32(o, true);
const getI32 = (v: DataView, o: number): number => v.getInt32(o, true);

function writeIndexList(cursor: BinaryCursor, list: readonly number[], cellCount: number): void {
  cursor.view.setUint32(cursor.offset, list.length, true);
  cursor.offset += 4;
  for (const idx of list) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= cellCount) {
      throw new RangeError('Índice de feição hidrológica fora da grade.');
    }
    cursor.view.setUint32(cursor.offset, idx, true);
    cursor.offset += 4;
  }
}

function readIndexList(cursor: BinaryCursor, cellCount: number, endOffset: number): number[] {
  if (cursor.offset + 4 > endOffset) throw new RangeError('Buffer hidrológico truncado.');
  const count = cursor.view.getUint32(cursor.offset, true);
  cursor.offset += 4;
  if (count > cellCount || cursor.offset + count * 4 > endOffset) {
    throw new RangeError('Contagem de índices hidrológicos inválida ou truncada.');
  }
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const idx = cursor.view.getUint32(cursor.offset, true);
    cursor.offset += 4;
    if (idx >= cellCount) throw new RangeError('Índice de feição hidrológica fora dos limites.');
    out.push(idx);
  }
  return out;
}

function computePayloadByteLength(grid: HydrologyGrid, cellCount: number): number {
  const listsCount =
    grid.rivers.length + grid.springs.length + grid.waterfalls.length + grid.lakes.length;
  const bytes =
    HYDROLOGY_CODEC.ORIGIN_BYTES +
    cellCount * HYDROLOGY_CODEC.BYTES_PER_CELL_ARRAYS +
    (HYDROLOGY_CODEC.LIST_COUNT + listsCount) * 4;
  if (!Number.isSafeInteger(bytes) || bytes > HYDROLOGY_CODEC.UINT32_MAX) {
    throw new RangeError('Payload hidrológico excede o limite uint32.');
  }
  return bytes;
}

function writeHeader(view: DataView, grid: HydrologyGrid, payloadByteLength: number): void {
  for (let i = 0; i < MAGIC_BYTES.length; i += 1) {
    view.setUint8(OFF_MAGIC + i, MAGIC_BYTES[i] ?? 0);
  }
  view.setUint16(OFF_VERSION, HYDROLOGY_CODEC.VERSION, true);
  view.setUint16(OFF_FLAGS, grid.periodic ? HYDROLOGY_CODEC.FLAG_PERIODIC : 0, true);
  view.setUint32(OFF_WIDTH, grid.width, true);
  view.setUint32(OFF_HEIGHT, grid.height, true);
  view.setFloat32(OFF_CELL_SIZE, grid.cellSizeM, true);
  view.setFloat32(OFF_SEA_LEVEL, grid.seaLevelM, true);
  view.setUint32(OFF_RIVER_THRESHOLD, grid.riverThreshold, true);
  view.setUint32(OFF_PAYLOAD_LENGTH, payloadByteLength, true);
  view.setUint32(OFF_CHECKSUM, 0, true);
}

function writeOrigin(cursor: BinaryCursor, x: number, z: number): void {
  putF64(cursor.view, cursor.offset, x);
  putF64(cursor.view, cursor.offset + 8, z);
  cursor.offset += 16;
}

function readOrigin(cursor: BinaryCursor): readonly [number, number] {
  const pair: readonly [number, number] = [
    getF64(cursor.view, cursor.offset),
    getF64(cursor.view, cursor.offset + 8),
  ];
  cursor.offset += 16;
  return pair;
}

export function encodeHydrologyBinary(grid: HydrologyGrid): Uint8Array {
  const cellCount = validateGridForEncode(grid);
  const payloadByteLength = computePayloadByteLength(grid, cellCount);
  const buffer = new ArrayBuffer(HYDROLOGY_CODEC.HEADER_BYTES + payloadByteLength);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  writeHeader(view, grid, payloadByteLength);
  const cursor: BinaryCursor = { view, offset: HYDROLOGY_CODEC.HEADER_BYTES };
  writeOrigin(cursor, grid.originX, grid.originZ);
  writeValues(cursor, grid.originalHeights, 8, putF64);
  writeValues(cursor, grid.filledHeights, 8, putF64);
  writeValues(cursor, grid.flowTo, 4, putI32);
  writeValues(cursor, grid.accumulation, 4, putU32);
  writeValues(cursor, grid.lakeLevelM, 8, putF64);
  writeValues(cursor, grid.riverWidthM, 4, putF32);
  writeValues(cursor, grid.flowDirX, 4, putF32);
  writeValues(cursor, grid.flowDirZ, 4, putF32);
  writeValues(cursor, grid.currentSpeedMps, 4, putF32);
  writeIndexList(cursor, grid.rivers, cellCount);
  writeIndexList(cursor, grid.springs, cellCount);
  writeIndexList(cursor, grid.waterfalls, cellCount);
  writeIndexList(cursor, grid.lakes, cellCount);
  view.setUint32(OFF_CHECKSUM, computeHydrologyChecksum(bytes), true);
  return bytes;
}

function parseHeader(bytes: Uint8Array, view: DataView) {
  if (bytes.byteLength < HYDROLOGY_CODEC.HEADER_BYTES) {
    throw new RangeError('Buffer hidrológico menor que o cabeçalho mínimo.');
  }
  if (!MAGIC_BYTES.every((expected, i) => bytes[OFF_MAGIC + i] === expected)) {
    throw new RangeError('Magic bytes inválidos no binário hidrológico (esperado COVH).');
  }
  const version = view.getUint16(OFF_VERSION, true);
  if (version !== HYDROLOGY_CODEC.VERSION) {
    throw new RangeError(`Versão hidrológica não suportada: ${version}.`);
  }
  const flags = view.getUint16(OFF_FLAGS, true);
  const width = view.getUint32(OFF_WIDTH, true);
  const height = view.getUint32(OFF_HEIGHT, true);
  const cellSizeM = view.getFloat32(OFF_CELL_SIZE, true);
  const seaLevelM = view.getFloat32(OFF_SEA_LEVEL, true);
  const riverThreshold = view.getUint32(OFF_RIVER_THRESHOLD, true);
  const payloadByteLength = view.getUint32(OFF_PAYLOAD_LENGTH, true);
  const checksumFnv1a = view.getUint32(OFF_CHECKSUM, true);
  assertPositiveUint32(width, 'width');
  assertPositiveUint32(height, 'height');
  assertPositiveUint32(riverThreshold, 'riverThreshold');
  if (!Number.isFinite(cellSizeM) || cellSizeM <= 0 || !Number.isFinite(seaLevelM)) {
    throw new RangeError('Metadados físicos inválidos no cabeçalho hidrológico.');
  }
  if (bytes.byteLength !== HYDROLOGY_CODEC.HEADER_BYTES + payloadByteLength) {
    throw new RangeError('Comprimento do buffer hidrológico diverge do payloadByteLength.');
  }
  return {
    periodic: (flags & HYDROLOGY_CODEC.FLAG_PERIODIC) !== 0,
    width,
    height,
    cellSizeM,
    seaLevelM,
    riverThreshold,
    payloadByteLength,
    checksumFnv1a,
  };
}

export function decodeHydrologyBinary(input: Uint8Array): HydrologyGrid {
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const header = parseHeader(input, view);
  if (computeHydrologyChecksum(input) !== header.checksumFnv1a) {
    throw new RangeError('Checksum FNV-1a inválido no binário hidrológico.');
  }
  const cellCount = header.width * header.height;
  const fixedBytes =
    HYDROLOGY_CODEC.ORIGIN_BYTES +
    cellCount * HYDROLOGY_CODEC.BYTES_PER_CELL_ARRAYS +
    HYDROLOGY_CODEC.LIST_COUNT * 4;
  if (!Number.isSafeInteger(cellCount) || header.payloadByteLength < fixedBytes) {
    throw new RangeError('Payload hidrológico insuficiente para as dimensões declaradas.');
  }
  const endOffset = HYDROLOGY_CODEC.HEADER_BYTES + header.payloadByteLength;
  const cursor: BinaryCursor = { view, offset: HYDROLOGY_CODEC.HEADER_BYTES };
  const [originX, originZ] = readOrigin(cursor);
  const originalHeights = readValues(cursor, new Float64Array(cellCount), 8, getF64);
  const filledHeights = readValues(cursor, new Float64Array(cellCount), 8, getF64);
  const flowTo = readValues(cursor, new Int32Array(cellCount), 4, getI32);
  const accumulation = readValues(cursor, new Uint32Array(cellCount), 4, getU32);
  const lakeLevelM = readValues(cursor, new Float64Array(cellCount), 8, getF64);
  const riverWidthM = readValues(cursor, new Float32Array(cellCount), 4, getF32);
  const flowDirX = readValues(cursor, new Float32Array(cellCount), 4, getF32);
  const flowDirZ = readValues(cursor, new Float32Array(cellCount), 4, getF32);
  const currentSpeedMps = readValues(cursor, new Float32Array(cellCount), 4, getF32);
  const rivers = readIndexList(cursor, cellCount, endOffset);
  const springs = readIndexList(cursor, cellCount, endOffset);
  const waterfalls = readIndexList(cursor, cellCount, endOffset);
  const lakes = readIndexList(cursor, cellCount, endOffset);
  if (cursor.offset !== endOffset) {
    throw new RangeError('Bytes extras inesperados no final do binário hidrológico.');
  }
  return {
    width: header.width,
    height: header.height,
    cellSizeM: header.cellSizeM,
    periodic: header.periodic,
    originX,
    originZ,
    seaLevelM: header.seaLevelM,
    riverThreshold: header.riverThreshold,
    originalHeights,
    filledHeights,
    flowTo,
    accumulation,
    riverWidthM,
    flowDirX,
    flowDirZ,
    currentSpeedMps,
    lakeLevelM,
    rivers,
    springs,
    waterfalls,
    lakes,
  };
}
