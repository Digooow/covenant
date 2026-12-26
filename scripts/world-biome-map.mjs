import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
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
import { encodePng } from './png-encode.mjs';

const SPAWN_COLOR = [220, 40, 40];
const SPAWN_MARK_PX = 4;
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
