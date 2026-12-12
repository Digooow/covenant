import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { parseArgs } from 'node:util';
import {
  ATLAS_MAP_WATER_COLOR,
  DEFAULT_WORLD_MAP_ID,
  WORLD_BIOMES,
  dominantBiome,
  getWorldMapLayout,
  sampleAtlasMapColor,
  sampleBiomeWeights,
  worldPeriod,
  worldSpawnPosition,
} from '../packages/shared/dist/index.mjs';

const SPAWN_COLOR = [220, 40, 40];
const SPAWN_MARK_PX = 4;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const PNG_RGB_DEPTH = [8, 2, 0, 0, 0];
const CRC_POLY = 0xedb88320;

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? CRC_POLY ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, rgb) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  Buffer.from(PNG_RGB_DEPTH).copy(header, 8);
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let row = 0; row < height; row += 1) {
    rgb.copy(rows, row * (width * 3 + 1) + 1, row * width * 3, (row + 1) * width * 3);
  }
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(rows)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderMap({ layout, center, sizeM, pixels }) {
  const metresPerPixel = sizeM / pixels;
  const rgb = Buffer.alloc(pixels * pixels * 3);
  const counts = Object.fromEntries(WORLD_BIOMES.map((biome) => [biome, 0]));
  for (let row = 0; row < pixels; row += 1) {
    for (let col = 0; col < pixels; col += 1) {
      const point = {
        x: center.x + (col - pixels / 2) * metresPerPixel,
        z: center.z + (pixels / 2 - row) * metresPerPixel,
      };
      const color = sampleAtlasMapColor(layout, point, metresPerPixel);
      const near =
        Math.abs(col - pixels / 2) < SPAWN_MARK_PX && Math.abs(row - pixels / 2) < SPAWN_MARK_PX;
      rgb.set((near ? SPAWN_COLOR : color).map(Math.round), (row * pixels + col) * 3);
      if (color !== ATLAS_MAP_WATER_COLOR)
        counts[dominantBiome(sampleBiomeWeights(layout, point))] += 1;
    }
  }
  return { png: encodePng(pixels, pixels, rgb), counts };
}

const { values } = parseArgs({
  options: {
    out: { type: 'string', default: 'biome-map.png' },
    size: { type: 'string' },
    pixels: { type: 'string', default: '800' },
  },
});

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const period = worldPeriod(layout);
const spawn = worldSpawnPosition(layout);
const sizeM = Number(values.size ?? Math.min(period.x, period.z));
const { png, counts } = renderMap({
  layout,
  center: spawn,
  sizeM,
  pixels: Number(values.pixels),
});
writeFileSync(resolve(values.out), png);
const land = Object.values(counts).reduce((sum, value) => sum + value, 0) || 1;
for (const biome of WORLD_BIOMES) {
  console.log(`${biome.padEnd(10)} ${((counts[biome] / land) * 100).toFixed(1)}%`);
}
console.log(`Mapa salvo em ${resolve(values.out)} (${sizeM} m, centro no spawn).`);
