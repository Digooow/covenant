import {
  HEX_DIRECTION_COUNT,
  type HexIndex,
  type WorldMapLayout,
  hexAt,
  hexCenter,
  hexCorner,
  hexNeighbor,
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

export interface ChunkCollider {
  readonly positions: number[];
  readonly indices: number[];
}

type Rgb = readonly [number, number, number];

const SURFACE_COLORS = {
  SEABED: [0.55, 0.62, 0.5],
  SAND: [0.91, 0.81, 0.56],
  MEADOW: [0.3, 0.6, 0.17],
  HILL: [0.25, 0.5, 0.14],
  HIGHLAND: [0.47, 0.52, 0.4],
} as const satisfies Record<string, Rgb>;

const SURFACE_SHADING = {
  SAND_MAX_HEIGHT_M: 0.75,
  HILL_TINT_HEIGHT_M: 8,
  HIGHLAND_START_M: 10,
  HIGHLAND_SPAN_M: 5,
  WALL_SHADE: 0.72,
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

function createHeightLookup(layout: WorldMapLayout): (index: HexIndex) => number {
  const cache = new Map<string, number>();
  return (index) => {
    const id = `${index.col}:${index.row}`;
    const cached = cache.get(id);
    if (cached !== undefined) return cached;
    const height = hexTerrainHeight(layout, index.col, index.row);
    cache.set(id, height);
    return height;
  };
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

function shade(color: Rgb, factor: number): Rgb {
  return [color[0] * factor, color[1] * factor, color[2] * factor];
}

class SurfaceWriter {
  readonly positions: number[] = [];
  readonly indices: number[] = [];
  readonly colors: number[] = [];

  vertex(x: number, y: number, z: number, color: Rgb): number {
    this.positions.push(x, y, z);
    this.colors.push(color[0], color[1], color[2], 1);
    return this.positions.length / 3 - 1;
  }
}

function writeTop(
  writer: SurfaceWriter,
  layout: WorldMapLayout,
  index: HexIndex,
  height: number,
  color: Rgb,
): void {
  const center = hexCenter(layout.hexRadiusM, index.col, index.row);
  const hub = writer.vertex(center.x, height, center.z, color);
  for (let corner = 0; corner < HEX_DIRECTION_COUNT; corner += 1) {
    const point = hexCorner(layout.hexRadiusM, center, corner);
    writer.vertex(point.x, height, point.z, color);
  }
  for (let corner = 0; corner < HEX_DIRECTION_COUNT; corner += 1) {
    const next = (corner + 1) % HEX_DIRECTION_COUNT;
    writer.indices.push(hub, hub + 1 + corner, hub + 1 + next);
  }
}

function writeWall(
  writer: SurfaceWriter,
  layout: WorldMapLayout,
  index: HexIndex,
  direction: number,
  span: readonly [top: number, bottom: number],
  color: Rgb,
): void {
  const center = hexCenter(layout.hexRadiusM, index.col, index.row);
  const start = hexCorner(layout.hexRadiusM, center, direction);
  const end = hexCorner(layout.hexRadiusM, center, (direction + 1) % HEX_DIRECTION_COUNT);
  const [top, bottom] = span;
  const a = writer.vertex(start.x, top, start.z, color);
  const b = writer.vertex(end.x, top, end.z, color);
  const c = writer.vertex(end.x, bottom, end.z, color);
  const d = writer.vertex(start.x, bottom, start.z, color);
  writer.indices.push(a, c, b, a, d, c);
}

export function buildChunkSurface(layout: WorldMapLayout, key: ChunkKey): ChunkSurface {
  const heightOf = createHeightLookup(layout);
  const writer = new SurfaceWriter();
  for (const index of chunkHexes(layout, key)) {
    const height = heightOf(index);
    const variation =
      1 + (tileHash(index.col, index.row, 0) - 0.5) * SURFACE_SHADING.TILE_VARIATION * 2;
    const color = shade(surfaceColorFor(layout, height), variation);
    writeTop(writer, layout, index, height, color);
    for (let direction = 0; direction < HEX_DIRECTION_COUNT; direction += 1) {
      const neighborHeight = heightOf(hexNeighbor(index, direction));
      if (neighborHeight >= height) continue;
      writeWall(
        writer,
        layout,
        index,
        direction,
        [height, neighborHeight],
        shade(color, SURFACE_SHADING.WALL_SHADE),
      );
    }
  }
  return writer;
}

function latticeTriangles(evenRow: boolean, lower: number, upper: number): readonly number[] {
  return evenRow
    ? [lower, lower + 1, upper, lower + 1, upper + 1, upper]
    : [lower, lower + 1, upper + 1, lower, upper + 1, upper];
}

export function buildChunkCollider(layout: WorldMapLayout, key: ChunkKey): ChunkCollider {
  const heightOf = createHeightLookup(layout);
  const span = layout.chunkHexes + 1;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let localRow = 0; localRow < span; localRow += 1) {
    for (let localCol = 0; localCol < span; localCol += 1) {
      const index = {
        col: key.cx * layout.chunkHexes + localCol,
        row: key.cz * layout.chunkHexes + localRow,
      };
      const center = hexCenter(layout.hexRadiusM, index.col, index.row);
      positions.push(center.x, heightOf(index), center.z);
    }
  }
  for (let localRow = 0; localRow < span - 1; localRow += 1) {
    const evenRow = (key.cz * layout.chunkHexes + localRow) % 2 === 0;
    for (let localCol = 0; localCol < span - 1; localCol += 1) {
      const lower = localRow * span + localCol;
      indices.push(...latticeTriangles(evenRow, lower, lower + span));
    }
  }
  return { positions, indices };
}
