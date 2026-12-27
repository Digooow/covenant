#!/usr/bin/env node
/**
 * Congela a região fixa do mundo (`npm run world:bake-region`). Um comando faz tudo:
 * 1. roda o gerador uma vez e grava a lista de árvores, pedras e arbustos, que a API serve;
 * 2. monta o tapete 3D da vegetação baixa da região para a vista de longe;
 * 3. monta as versões 3D leves dos modelos usados na região.
 * Rode de novo sempre que o gerador, o relevo ou os modelos mudarem. A versão da lista é o hash do
 * conteúdo: sem mudança, o arquivo sai idêntico.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { gzipSync } from 'node:zlib';
import {
  DEFAULT_WORLD_MAP_ID,
  FIXED_REGION,
  WORLD_OBJECT_KINDS,
  encodeRegionObjects,
  getWorldMapLayout,
  regionChunkFrame,
  sampleSurfaceHeight,
} from '../../packages/shared/dist/index.mjs';
import { CARPET_KINDS, createCarpetBaker } from './carpet.mjs';
import { decodeGlb } from './glb-decode.mjs';
import { buildLightSolid, buildLightTree, measurePlant } from './light-model.mjs';
import { joinTreeParts } from './model-surface.mjs';
import { loadWorldGenerator } from './world-generator.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const OUT_DIR = path.join(REPO_ROOT, 'apps/api/assets/world-regions');
const MODELS_OUT = path.join(
  REPO_ROOT,
  'apps/web/src/app/features/world-sandbox/services/world-region-models.data.json',
);
const TREE_KINDS = new Set(['tree', 'pine', 'deadTree']);
/** Árvore seca: casca numa peça e folhas ralas na outra, pintadas pela paleta do jogo. */
const TWO_PART_KINDS = new Set(['deadTree']);
const SOLID_KINDS = new Set(['rock', 'boulder']);
const FIXED_KINDS = new Set(WORLD_OBJECT_KINDS);
const CARPET = new Set(CARPET_KINDS);

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const chunkSize = regionChunkFrame(layout);

function modelOf(generator, placement) {
  const models = generator.NATURE_KIT_CATALOG[placement.kind];
  return models[placement.variant % models.length];
}

function glbPath(generator, model, tier) {
  return path.join(REPO_ROOT, 'apps/web/public', generator.natureModelUrl(model, tier));
}

/** Área e cor de cada planta baixa no tamanho real, pelo modelo que o jogo desenha de perto. */
async function measureCarpetModels(generator) {
  const models = new Set(CARPET_KINDS.flatMap((kind) => generator.NATURE_KIT_CATALOG[kind]));
  const looks = await Promise.all(
    Array.from(models, async (model) => {
      const look = measurePlant(await decodeGlb(glbPath(generator, model, 'lite')));
      const slim = model.slim ?? 1;
      const tint = model.tint ?? [1, 1, 1];
      const real = {
        heightM: model.heightM,
        top: look.topArea * model.heightM ** 2 * slim ** 2,
        side: look.sideArea * model.heightM ** 2 * slim,
        color: look.color.map((value, k) => value * tint[k]),
      };
      return [model, real];
    }),
  );
  return new Map(looks);
}

function plantAt(placement, look) {
  const { x, z, scale } = placement;
  const area = scale ** 2;
  return {
    x,
    z,
    heightM: look.heightM * scale,
    top: look.top * area,
    side: look.side * area,
    color: look.color,
  };
}

function createCarpet() {
  return createCarpetBaker({
    region: FIXED_REGION,
    chunkSize,
    heightAt: (x, z) => sampleSurfaceHeight(layout, { x, z }),
  });
}

/** Uma faixa de linhas de pedaços: a lista fixa de cada pedaço e a parte dela no tapete. */
async function bakeRows(fromRow, toRow) {
  const generator = await loadWorldGenerator(REPO_ROOT);
  const looks = await measureCarpetModels(generator);
  const carpet = createCarpet();
  const chunks = [];
  for (let row = fromRow; row < toRow; row += 1) {
    for (let col = 0; col < FIXED_REGION.chunksX; col += 1) {
      const chunk = {
        cx: FIXED_REGION.originCx + col,
        cz: FIXED_REGION.originCz + row,
      };
      const placements = generator.generateChunkScenery(layout, chunk);
      const low = placements.filter((placement) => CARPET.has(placement.kind));
      for (const plant of low) carpet.add(plantAt(plant, looks.get(modelOf(generator, plant))));
      chunks.push(placements.filter((placement) => FIXED_KINDS.has(placement.kind)));
    }
  }
  return { chunks, cells: carpet.cells };
}

function bakeRowsInWorker(fromRow, toRow) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { fromRow, toRow },
    });
    worker.once('message', resolve);
    worker.once('error', reject);
  });
}

async function bakeRegionFiles() {
  const threads = Math.max(1, Math.min(availableParallelism(), FIXED_REGION.chunksZ));
  const span = Math.ceil(FIXED_REGION.chunksZ / threads);
  const strips = Array.from({ length: Math.ceil(FIXED_REGION.chunksZ / span) }, (_, index) => [
    index * span,
    Math.min(FIXED_REGION.chunksZ, (index + 1) * span),
  ]);
  const parts = await Promise.all(strips.map(([from, to]) => bakeRowsInWorker(from, to)));
  const chunks = parts.flatMap((part) => part.chunks);
  const carpet = createCarpet();
  for (const part of parts) carpet.merge(part.cells);
  const chunkAt = ({ cx, cz }) =>
    chunks[(cz - FIXED_REGION.originCz) * FIXED_REGION.chunksX + cx - FIXED_REGION.originCx];
  return {
    objects: encodeRegionObjects(layout, FIXED_REGION, chunkAt),
    carpet: carpet.encode(),
    chunks,
  };
}

const CHANNEL = { SHIFTS: [16, 8, 0], MASK: 0xff };
/** A paleta já é a cor na tela; o shader de longe clareia com este expoente (`LEAF_TONE`). */
const SCREEN_TO_LIGHT = 1 / 0.64;

/** Cor média da copa rala: entre a sombra e o tom do meio da paleta. */
const paletteLight = ({ shadow, mid }) =>
  CHANNEL.SHIFTS.map((shift) => {
    const tone = (hex) => ((hex >> shift) & CHANNEL.MASK) / CHANNEL.MASK;
    return ((tone(shadow) + tone(mid)) / 2) ** SCREEN_TO_LIGHT;
  });

async function decodeTree(generator, model, kind) {
  const file = glbPath(generator, model, 'far');
  const mesh = await decodeGlb(file);
  if (!TWO_PART_KINDS.has(kind)) return mesh;
  return joinTreeParts(mesh, await decodeGlb(file, { part: 1 }), paletteLight(model.foliage));
}

function lightLevels(generator, model, kind, mesh) {
  if (TREE_KINDS.has(kind)) {
    return buildLightTree(mesh, generator.leafShellSpecFor(model.file)?.crownFrom ?? 0.3);
  }
  return buildLightSolid(mesh, 0);
}

/** Todas as árvores e pedras do catálogo, não só as da região: outra região usa o mesmo arquivo. */
async function bakeLightModels(generator) {
  const kindOf = new Map();
  const kinds = [...TREE_KINDS, ...SOLID_KINDS];
  for (const kind of kinds) {
    for (const model of generator.NATURE_KIT_CATALOG[kind]) {
      if (!kindOf.has(model)) kindOf.set(model, kind);
    }
  }
  const entries = Array.from(kindOf, async ([model, kind]) => {
    const leafy = TREE_KINDS.has(kind);
    const mesh = leafy
      ? await decodeTree(generator, model, kind)
      : await decodeGlb(glbPath(generator, model, 'lite'));
    return [model.file, { leafy, levels: lightLevels(generator, model, kind, mesh) }];
  });
  return Object.fromEntries(await Promise.all(entries));
}

function writeRegionFile(name, bytes) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, name), bytes);
  const kb = (value) => `${(value / 1024).toFixed(0)} KB`;
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
  console.log(`${name}: ${kb(bytes.length)} (${kb(gzipSync(bytes).length)} comprimido), ${hash}`);
}

async function bakeRegion() {
  const [{ objects, carpet, chunks }, models] = await Promise.all([
    bakeRegionFiles(),
    loadWorldGenerator(REPO_ROOT).then((generator) => bakeLightModels(generator)),
  ]);
  writeRegionFile(`${FIXED_REGION.id}.objects.bin`, objects);
  writeRegionFile(`${FIXED_REGION.id}.carpet.bin`, carpet);
  fs.writeFileSync(MODELS_OUT, `${JSON.stringify(models)}\n`);
  const perKind = {};
  for (const { kind } of chunks.flat()) perKind[kind] = (perKind[kind] ?? 0) + 1;
  console.log('Objetos fixos:', perKind);
}

if (isMainThread) await bakeRegion();
else parentPort.postMessage(await bakeRows(workerData.fromRow, workerData.toRow));
