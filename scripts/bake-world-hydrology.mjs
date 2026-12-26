import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import * as shared from '../packages/shared/dist/index.mjs';

const DEFAULT_GRID = 32;
const DEFAULT_STEP_M = 32;
const DEFAULT_OUT = 'apps/web/public/assets/world/hydrology.covh';

function parsePositiveInt(raw, label) {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${label} deve ser um inteiro positivo.`);
  }
  return value;
}

function parsePositiveFinite(raw, label) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} deve ser um número finito positivo.`);
  }
  return value;
}

function parseFinite(raw, label) {
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new RangeError(`${label} deve ser um número finito.`);
  }
  return value;
}

export function parseBakeHydrologyArgs(argv) {
  const { values } = parseArgs({
    args: argv,
    strict: true,
    options: {
      grid: { type: 'string', default: String(DEFAULT_GRID) },
      step: { type: 'string', default: String(DEFAULT_STEP_M) },
      centerX: { type: 'string', default: '0' },
      centerZ: { type: 'string', default: '0' },
      'dry-run': { type: 'boolean', default: false },
      out: { type: 'string' },
    },
  });
  const dryRun = Boolean(values['dry-run']);
  const out = values.out ? resolve(values.out) : resolve(DEFAULT_OUT);
  return {
    grid: parsePositiveInt(values.grid, '--grid'),
    stepM: parsePositiveFinite(values.step, '--step'),
    centerX: parseFinite(values.centerX, '--centerX'),
    centerZ: parseFinite(values.centerZ, '--centerZ'),
    dryRun,
    out: dryRun ? null : out,
  };
}

function defaultDeps() {
  const encoder = shared.encodeHydrologyBinary;
  if (typeof encoder !== 'function') {
    throw new Error(
      'encodeHydrologyBinary não está exportado em @covenant/shared/dist/index.mjs; reexporte em packages/shared/src/index.ts e rode npm run build:shared.',
    );
  }
  return {
    layout: shared.getWorldMapLayout(shared.DEFAULT_WORLD_MAP_ID),
    sampleNaturalHeight: shared.sampleNaturalHeight,
    computeHydrologyGrid: shared.computeHydrologyGrid,
    verifyAllLandDrainsToWater: shared.verifyAllLandDrainsToWater,
    encodeHydrologyBinary: encoder,
  };
}

export function bakeWorldHydrology(options, injectedDeps) {
  const deps = injectedDeps ?? defaultDeps();
  const halfSpanM = (options.grid * options.stepM) / 2;
  const originX = options.centerX - halfSpanM;
  const originZ = options.centerZ - halfSpanM;
  const heights = new Float64Array(options.grid * options.grid);
  for (let z = 0; z < options.grid; z += 1) {
    const worldZ = originZ + (z + 0.5) * options.stepM;
    for (let x = 0; x < options.grid; x += 1) {
      const worldX = originX + (x + 0.5) * options.stepM;
      heights[z * options.grid + x] = deps.sampleNaturalHeight(deps.layout, {
        x: worldX,
        z: worldZ,
      });
    }
  }
  const hydrology = deps.computeHydrologyGrid({
    width: options.grid,
    height: options.grid,
    cellSizeM: options.stepM,
    heights,
    seaLevelM: deps.layout.waterLevelM,
    periodic: false,
    originX,
    originZ,
  });
  if (!deps.verifyAllLandDrainsToWater(hydrology)) {
    throw new Error('Validação hidrológica falhou: nem toda terra drena para a água.');
  }
  const encoded = deps.encodeHydrologyBinary(hydrology);
  if (!options.dryRun && options.out) {
    mkdirSync(dirname(options.out), { recursive: true });
    writeFileSync(options.out, encoded);
  }
  return {
    grid: options.grid,
    stepM: options.stepM,
    centerX: options.centerX,
    centerZ: options.centerZ,
    originX,
    originZ,
    bytes: encoded.byteLength,
    rivers: hydrology.rivers.length,
    springs: hydrology.springs.length,
    lakes: hydrology.lakes.length,
    waterfalls: hydrology.waterfalls.length,
    dryRun: options.dryRun,
    out: options.out,
  };
}

function isExecutedDirectly() {
  return process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isExecutedDirectly()) {
  const options = parseBakeHydrologyArgs(process.argv.slice(2));
  const stats = bakeWorldHydrology(options);
  console.log(JSON.stringify(stats));
}
