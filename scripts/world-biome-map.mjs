import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { parseArgs } from 'node:util';
import {
  DEFAULT_WORLD_MAP_ID,
  WORLD_BIOMES,
  getWorldMapLayout,
  sampleBiomeWeights,
  sampleNaturalHeight,
  sampleSurfaceHeight,
  sampleTrailWeight,
  worldPeriod,
  worldSpawnPosition,
} from '../packages/shared/dist/index.mjs';

const BIOME_MAP_COLORS = {
  campo: [126, 176, 84],
  campoFlorido: [214, 150, 196],
  floresta: [30, 78, 40],
  bosque: [78, 130, 64],
  planicie: [182, 196, 112],
  capimAlto: [196, 170, 76],
  pantano: [70, 96, 74],
  pedreira: [132, 128, 122],
  deserto: [228, 200, 140],
  vulcanico: [70, 52, 52],
};
const WATER_COLOR = [64, 132, 168];
const TRAIL_COLOR = [150, 96, 52];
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

function biomeColor(weights) {
  return [0, 1, 2].map((channel) =>
    WORLD_BIOMES.reduce((sum, biome) => sum + weights[biome] * BIOME_MAP_COLORS[biome][channel], 0),
  );
}

const SHADE_LIGHT = [-0.6, 0.55, 0.6];
const SHADE_STRENGTH = 0.9;

function hillShade(layout, point, metresPerPixel) {
  const step = Math.max(1, metresPerPixel);
  const east = sampleSurfaceHeight(layout, { x: point.x + step, z: point.z });
  const north = sampleSurfaceHeight(layout, { x: point.x, z: point.z + step });
  const here = sampleSurfaceHeight(layout, point);
  const nx = -(east - here) / step;
  const nz = -(north - here) / step;
  const length = Math.hypot(nx, 1, nz);
  const lit = (nx * SHADE_LIGHT[0] + SHADE_LIGHT[1] + nz * SHADE_LIGHT[2]) / length;
  return { here, shade: 1 + (lit - SHADE_LIGHT[1]) * SHADE_STRENGTH };
}

function pixelColor(layout, point, metresPerPixel) {
  if (sampleNaturalHeight(layout, point) <= layout.waterLevelM) return WATER_COLOR;
  const { here, shade } = hillShade(layout, point, metresPerPixel);
  if (here <= layout.waterLevelM) return WATER_COLOR;
  const weights = sampleBiomeWeights(layout, point);
  const color = biomeColor(weights).map((value) => Math.min(255, Math.max(0, value * shade)));
  const trail = metresPerPixel <= 4 ? sampleTrailWeight(layout, point, weights) : 0;
  return color.map((value, channel) => value + (TRAIL_COLOR[channel] - value) * trail);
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
      const color = pixelColor(layout, point, metresPerPixel);
      const near =
        Math.abs(col - pixels / 2) < SPAWN_MARK_PX && Math.abs(row - pixels / 2) < SPAWN_MARK_PX;
      rgb.set((near ? SPAWN_COLOR : color).map(Math.round), (row * pixels + col) * 3);
      if (color !== WATER_COLOR) {
        const weights = sampleBiomeWeights(layout, point);
        const best = WORLD_BIOMES.reduce((a, b) => (weights[b] > weights[a] ? b : a));
        counts[best] += 1;
      }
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
