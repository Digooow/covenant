import { type HexIndex, type WorldMapLayout, hexAt } from '@covenant/shared';

export interface ChunkKey {
  readonly cx: number;
  readonly cz: number;
}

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

export function createWantedChunksReader(
  radius: number,
): (center: ChunkKey) => readonly ChunkKey[] {
  let cachedId: string | null = null;
  let cachedKeys: readonly ChunkKey[] = [];
  return (center) => {
    const id = chunkId(center);
    if (cachedId !== id) {
      cachedId = id;
      cachedKeys = chunksAround(center, radius);
    }
    return cachedKeys;
  };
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
