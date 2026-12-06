import {
  type HexIndex,
  type WorldMapLayout,
  hexAt,
  hexCenter,
  hexTerrainHeight,
} from '@covenant/shared';

export interface ChunkKey {
  readonly cx: number;
  readonly cz: number;
}

export interface ChunkSurface {
  readonly positions: number[];
  readonly indices: number[];
  readonly colors: number[];
}

type Rgb = readonly [number, number, number];

const SURFACE_COLORS = {
  SEABED: [0.42, 0.62, 0.6],
  SAND: [0.88, 0.79, 0.6],
  MEADOW: [0.5, 0.63, 0.3],
  HILL: [0.36, 0.52, 0.26],
  HIGHLAND: [0.6, 0.57, 0.46],
} as const satisfies Record<string, Rgb>;

const SURFACE_SHADING = {
  SAND_MAX_HEIGHT_M: 0.75,
  HILL_TINT_HEIGHT_M: 8,
  HIGHLAND_START_M: 10,
  HIGHLAND_SPAN_M: 5,
  TILE_VARIATION: 0.06,
} as const;

const TILE_HASH = { COL: 73_856_093, ROW: 19_349_663, RANGE: 4_294_967_296 } as const;

export function chunkId(key: ChunkKey): string {
  return `${key.cx}:${key.cz}`;
}

export function chunkKeyAt(layout: WorldMapLayout, x: number, z: number): ChunkKey {
  const index = hexAt(layout.hexRadiusM, x, z);
  return {
    cx: Math.floor(index.col / layout.chunkHexes),
    cz: Math.floor(index.row / layout.chunkHexes),
  };
}

export function chunksAround(center: ChunkKey, radius: number): readonly ChunkKey[] {
  const keys: ChunkKey[] = [];
  for (let dz = -radius; dz <= radius; dz += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      keys.push({ cx: center.cx + dx, cz: center.cz + dz });
    }
  }
  return keys.sort(
    (a, b) =>
      Math.hypot(a.cx - center.cx, a.cz - center.cz) -
      Math.hypot(b.cx - center.cx, b.cz - center.cz),
  );
}

export function chunkHexes(layout: WorldMapLayout, key: ChunkKey): readonly HexIndex[] {
  const size = layout.chunkHexes;
  return Array.from({ length: size * size }, (_, index) => ({
    col: key.cx * size + (index % size),
    row: key.cz * size + Math.floor(index / size),
  }));
}

export function tileHash(col: number, row: number, salt: number): number {
  const mixed = Math.imul(col, TILE_HASH.COL) ^ Math.imul(row, TILE_HASH.ROW) ^ salt;
  let state = mixed >>> 0;
  state = Math.imul(state ^ (state >>> 16), 0x45d9f3b) >>> 0;
  state = Math.imul(state ^ (state >>> 16), 0x45d9f3b) >>> 0;
  return ((state ^ (state >>> 16)) >>> 0) / TILE_HASH.RANGE;
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  const clamped = Math.min(1, Math.max(0, t));
  return [
    a[0] + (b[0] - a[0]) * clamped,
    a[1] + (b[1] - a[1]) * clamped,
    a[2] + (b[2] - a[2]) * clamped,
  ];
}

export function surfaceColorFor(layout: WorldMapLayout, height: number): Rgb {
  if (height <= layout.waterLevelM) return SURFACE_COLORS.SEABED;
  if (height < SURFACE_SHADING.SAND_MAX_HEIGHT_M) return SURFACE_COLORS.SAND;
  const green = mix(
    SURFACE_COLORS.MEADOW,
    SURFACE_COLORS.HILL,
    height / SURFACE_SHADING.HILL_TINT_HEIGHT_M,
  );
  return mix(
    green,
    SURFACE_COLORS.HIGHLAND,
    (height - SURFACE_SHADING.HIGHLAND_START_M) / SURFACE_SHADING.HIGHLAND_SPAN_M,
  );
}

function tintedColorFor(layout: WorldMapLayout, index: HexIndex, height: number): Rgb {
  const color = surfaceColorFor(layout, height);
  const factor = 1 + (tileHash(index.col, index.row, 0) - 0.5) * SURFACE_SHADING.TILE_VARIATION * 2;
  return [color[0] * factor, color[1] * factor, color[2] * factor];
}

function latticeTriangles(evenRow: boolean, lower: number, upper: number): readonly number[] {
  return evenRow
    ? [lower, lower + 1, upper, lower + 1, upper + 1, upper]
    : [lower, lower + 1, upper + 1, lower, upper + 1, upper];
}

export function buildChunkSurface(layout: WorldMapLayout, key: ChunkKey): ChunkSurface {
  const span = layout.chunkHexes + 1;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  for (let localRow = 0; localRow < span; localRow += 1) {
    for (let localCol = 0; localCol < span; localCol += 1) {
      const index = {
        col: key.cx * layout.chunkHexes + localCol,
        row: key.cz * layout.chunkHexes + localRow,
      };
      const center = hexCenter(layout.hexRadiusM, index.col, index.row);
      const height = hexTerrainHeight(layout, index.col, index.row);
      positions.push(center.x, height, center.z);
      colors.push(...tintedColorFor(layout, index, height), 1);
    }
  }
  for (let localRow = 0; localRow < span - 1; localRow += 1) {
    const evenRow = (key.cz * layout.chunkHexes + localRow) % 2 === 0;
    for (let localCol = 0; localCol < span - 1; localCol += 1) {
      const lower = localRow * span + localCol;
      indices.push(...latticeTriangles(evenRow, lower, lower + span));
    }
  }
  return { positions, indices, colors };
}
