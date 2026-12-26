import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import {
  DEFAULT_WORLD_MAP_ID,
  getWorldMapLayout,
  sampleAtlasMapColor,
  worldPeriod,
  worldSpawnPosition,
} from '../packages/shared/dist/index.mjs';
import { encodePng } from './png-encode.mjs';

/**
 * Gera a imagem do mapa do mundo inteiro que o jogo abre na hora (tecla M). Mesmo enquadramento e
 * mesma cor por pixel de `AtlasMapRaster` (apps/web/.../world-atlas-map.model.ts). Rode de novo
 * sempre que o mundo mudar: `npm run world:atlas-map`. Se esquecer, o jogo percebe a diferença,
 * pinta o mapa no navegador e guarda essa pintura no disco.
 */
const WORLD_PIXELS = 288;
const RGB_STRIDE = 3;
const OUT_DIR = 'apps/web/public/assets/world';

function atlasView(mapId) {
  const layout = getWorldMapLayout(mapId);
  const period = worldPeriod(layout);
  const spawn = worldSpawnPosition(layout);
  return {
    mapId,
    center: { x: spawn.x, z: spawn.z },
    sizeM: Math.min(period.x, period.z),
  };
}

function paintRows({ mapId, center, sizeM, pixels, fromRow, toRow }) {
  const layout = getWorldMapLayout(mapId);
  const rgb = new Uint8ClampedArray((toRow - fromRow) * pixels * RGB_STRIDE);
  for (let row = fromRow; row < toRow; row += 1) {
    for (let col = 0; col < pixels; col += 1) {
      const point = {
        x: center.x + ((col + 0.5) / pixels - 0.5) * sizeM,
        z: center.z + (0.5 - (row + 0.5) / pixels) * sizeM,
      };
      const color = sampleAtlasMapColor(layout, point, sizeM / pixels);
      rgb.set(color, ((row - fromRow) * pixels + col) * RGB_STRIDE);
    }
  }
  return rgb;
}

function paintBand(task) {
  return new Promise((resolveBand, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: task });
    worker.once('message', resolveBand);
    worker.once('error', reject);
  });
}

async function bake(mapId, pixels) {
  const view = atlasView(mapId);
  const bands = Math.max(1, Math.min(availableParallelism(), pixels));
  const rowsPerBand = Math.ceil(pixels / bands);
  const tasks = Array.from({ length: bands }, (_, band) => ({
    ...view,
    pixels,
    fromRow: band * rowsPerBand,
    toRow: Math.min(pixels, (band + 1) * rowsPerBand),
  })).filter((task) => task.fromRow < task.toRow);
  const parts = await Promise.all(tasks.map((task) => paintBand(task)));
  const rgb = Buffer.concat(parts.map((part) => Buffer.from(part.buffer)));
  const out = resolve(OUT_DIR, `atlas-mapa-${mapId}.png`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, encodePng(pixels, pixels, rgb));
  return out;
}

if (isMainThread) {
  const { values } = parseArgs({
    options: { map: { type: 'string', default: DEFAULT_WORLD_MAP_ID } },
  });
  const started = performance.now();
  const out = await bake(values.map, WORLD_PIXELS);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(`Mapa do mundo salvo em ${out} (${WORLD_PIXELS} px, ${seconds} s).`);
} else {
  parentPort?.postMessage(paintRows(workerData));
}
