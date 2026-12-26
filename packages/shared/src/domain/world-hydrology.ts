import {
  type FloodResult,
  type FlowResult,
  type GridDims,
  type LakeResult,
  WORLD_HYDROLOGY,
  buildFlowAndAccumulation,
  detectLakes,
  runPriorityFlood,
  wrapGridCoord,
  wrappedCellDelta,
} from './world-hydrology-flood';

export { WORLD_HYDROLOGY };

export interface HydrologyGridInput {
  readonly width: number;
  readonly height: number;
  readonly cellSizeM: number;
  readonly heights: Float64Array | readonly number[];
  readonly seaLevelM?: number;
  readonly riverThreshold?: number;
  readonly periodic?: boolean;
  readonly originX?: number;
  readonly originZ?: number;
}

export interface RiverSample {
  readonly widthM: number;
  readonly dirX: number;
  readonly dirZ: number;
  readonly currentSpeedMps: number;
  readonly accumulation: number;
}

export interface LakeSample {
  readonly levelM: number;
  readonly depthM: number;
}

export interface HydrologyGrid extends GridDims {
  readonly originX: number;
  readonly originZ: number;
  readonly seaLevelM: number;
  readonly riverThreshold: number;
  readonly originalHeights: Float64Array;
  readonly filledHeights: Float64Array;
  readonly flowTo: Int32Array;
  readonly accumulation: Uint32Array;
  readonly riverWidthM: Float32Array;
  readonly flowDirX: Float32Array;
  readonly flowDirZ: Float32Array;
  readonly currentSpeedMps: Float32Array;
  readonly lakeLevelM: Float64Array;
  readonly rivers: readonly number[];
  readonly springs: readonly number[];
  readonly waterfalls: readonly number[];
  readonly lakes: readonly number[];
}

interface ClassifyContext {
  readonly dims: GridDims;
  readonly original: Float64Array;
  readonly flooded: FloodResult;
  readonly flow: FlowResult;
  readonly lakeData: LakeResult;
  readonly seaLevelM: number;
  readonly riverThreshold: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function stepVector(dims: GridDims, fromIdx: number, toIdx: number): [number, number, number] {
  const rawDx = (toIdx % dims.width) - (fromIdx % dims.width);
  const rawDz = Math.trunc(toIdx / dims.width) - Math.trunc(fromIdx / dims.width);
  const dx = (dims.periodic ? wrappedCellDelta(rawDx, dims.width) : rawDx) * dims.cellSizeM;
  const dz = (dims.periodic ? wrappedCellDelta(rawDz, dims.height) : rawDz) * dims.cellSizeM;
  return [dx, dz, Math.hypot(dx, dz)];
}

function classifyWaterFeatures(ctx: ClassifyContext) {
  const { dims, original, flooded, flow, lakeData, seaLevelM, riverThreshold } = ctx;
  const total = original.length;
  const riverWidthM = new Float32Array(total);
  const flowDirX = new Float32Array(total);
  const flowDirZ = new Float32Array(total);
  const currentSpeedMps = new Float32Array(total);
  const hasUpstream = new Uint8Array(total);
  const rivers: number[] = [];
  const waterfalls: number[] = [];

  for (let i = 0; i < total; i += 1) {
    const acc = flow.accumulation[i] ?? 0;
    const isSea = (original[i] ?? 0) <= seaLevelM;
    if (acc < riverThreshold || isSea || Number.isFinite(lakeData.lakeLevelM[i])) continue;
    const width =
      WORLD_HYDROLOGY.MIN_RIVER_WIDTH_M +
      WORLD_HYDROLOGY.RIVER_WIDTH_SCALE * Math.sqrt(Math.max(0, acc - riverThreshold));
    riverWidthM[i] = clamp(
      width,
      WORLD_HYDROLOGY.MIN_RIVER_WIDTH_M,
      WORLD_HYDROLOGY.MAX_RIVER_WIDTH_M,
    );
    rivers.push(i);
    const target = flow.flowTo[i] ?? -1;
    if (target < 0) continue;
    hasUpstream[target] = 1;
    const [dx, dz, distM] = stepVector(dims, i, target);
    if (distM <= 0) continue;
    flowDirX[i] = dx / distM;
    flowDirZ[i] = dz / distM;
    const targetSurface = Math.max(seaLevelM, flooded.filled[target] ?? seaLevelM);
    const slope = Math.max(0, (flooded.filled[i] ?? 0) - targetSurface) / distM;
    const rawSpeed =
      WORLD_HYDROLOGY.MIN_CURRENT_SPEED_MPS + slope * WORLD_HYDROLOGY.CURRENT_SPEED_SLOPE_SCALE;
    currentSpeedMps[i] = clamp(
      rawSpeed,
      WORLD_HYDROLOGY.MIN_CURRENT_SPEED_MPS,
      WORLD_HYDROLOGY.MAX_CURRENT_SPEED_MPS,
    );
    if (slope >= WORLD_HYDROLOGY.WATERFALL_SLOPE_THRESHOLD) waterfalls.push(i);
  }
  return {
    riverWidthM,
    flowDirX,
    flowDirZ,
    currentSpeedMps,
    rivers,
    waterfalls,
    springs: rivers.filter((cell) => hasUpstream[cell] === 0),
  };
}

function assertPositiveInt(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 1) throw new RangeError(`${label} inválido.`);
}

function finiteOrDefault(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

function validateInput(input: HydrologyGridInput) {
  assertPositiveInt(input.width, 'width');
  assertPositiveInt(input.height, 'height');
  if (!Number.isFinite(input.cellSizeM) || input.cellSizeM <= 0) {
    throw new RangeError('cellSizeM inválido.');
  }
  if (input.heights.length !== input.width * input.height) {
    throw new RangeError('heights deve ter comprimento width * height.');
  }
  const seaLevelM = input.seaLevelM ?? 0;
  const riverThreshold = input.riverThreshold ?? WORLD_HYDROLOGY.RIVER_ACCUMULATION_THRESHOLD;
  if (!Number.isFinite(seaLevelM) || !Number.isFinite(riverThreshold) || riverThreshold < 1) {
    throw new RangeError('Parâmetros de nível do mar ou limiar de rio inválidos.');
  }
  return {
    dims: {
      width: input.width,
      height: input.height,
      cellSizeM: input.cellSizeM,
      periodic: input.periodic ?? false,
    },
    seaLevelM,
    riverThreshold,
    originX: finiteOrDefault(input.originX, 0),
    originZ: finiteOrDefault(input.originZ, 0),
  };
}

export function computeHydrologyGrid(input: HydrologyGridInput): HydrologyGrid {
  const cfg = validateInput(input);
  const originalHeights = Float64Array.from(input.heights);
  const flooded = runPriorityFlood(cfg.dims, originalHeights, cfg.seaLevelM);
  const flow = buildFlowAndAccumulation(cfg.dims, flooded);
  const lakeData = detectLakes(cfg.dims, originalHeights, flooded.spill, cfg.seaLevelM);
  const features = classifyWaterFeatures({
    dims: cfg.dims,
    original: originalHeights,
    flooded,
    flow,
    lakeData,
    seaLevelM: cfg.seaLevelM,
    riverThreshold: cfg.riverThreshold,
  });
  return {
    ...cfg.dims,
    originX: cfg.originX,
    originZ: cfg.originZ,
    seaLevelM: cfg.seaLevelM,
    riverThreshold: cfg.riverThreshold,
    originalHeights,
    filledHeights: flooded.filled,
    flowTo: flow.flowTo,
    accumulation: flow.accumulation,
    lakeLevelM: lakeData.lakeLevelM,
    lakes: lakeData.lakes,
    ...features,
  };
}

function cellIndexAt(grid: HydrologyGrid, x: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return -1;
  const rawX = Math.floor((x - grid.originX) / grid.cellSizeM);
  const rawZ = Math.floor((z - grid.originZ) / grid.cellSizeM);
  const cx = grid.periodic ? wrapGridCoord(rawX, grid.width) : rawX;
  const cz = grid.periodic ? wrapGridCoord(rawZ, grid.height) : rawZ;
  if (cx < 0 || cx >= grid.width || cz < 0 || cz >= grid.height) return -1;
  return cz * grid.width + cx;
}

export function sampleRiverAt(grid: HydrologyGrid, x: number, z: number): RiverSample | null {
  const index = cellIndexAt(grid, x, z);
  if (index < 0) return null;
  const widthM = grid.riverWidthM[index] ?? 0;
  if (widthM <= 0) return null;
  return {
    widthM,
    dirX: grid.flowDirX[index] ?? 0,
    dirZ: grid.flowDirZ[index] ?? 0,
    currentSpeedMps: grid.currentSpeedMps[index] ?? 0,
    accumulation: grid.accumulation[index] ?? 0,
  };
}

export function sampleLakeAt(grid: HydrologyGrid, x: number, z: number): LakeSample | null {
  const index = cellIndexAt(grid, x, z);
  if (index < 0) return null;
  const levelM = grid.lakeLevelM[index] ?? Number.NaN;
  if (!Number.isFinite(levelM)) return null;
  return { levelM, depthM: Math.max(0, levelM - (grid.originalHeights[index] ?? 0)) };
}

export function hydrologyMoistureBonus(distanceToWaterM: number): number {
  if (!Number.isFinite(distanceToWaterM)) return 0;
  const clamped = Math.max(0, distanceToWaterM);
  if (clamped >= WORLD_HYDROLOGY.MOISTURE_FALLOFF_M) return 0;
  const t = 1 - clamped / WORLD_HYDROLOGY.MOISTURE_FALLOFF_M;
  return t * t * (3 - 2 * t);
}

function traceCellToWater(grid: HydrologyGrid, start: number, state: Uint8Array): boolean {
  const path: number[] = [];
  let curr = start;
  while (curr >= 0 && state[curr] === 0) {
    const isWater =
      (grid.originalHeights[curr] ?? 0) <= grid.seaLevelM || Number.isFinite(grid.lakeLevelM[curr]);
    const next = grid.flowTo[curr] ?? -1;
    if (isWater || next < 0) break;
    if ((grid.filledHeights[next] ?? 0) >= (grid.filledHeights[curr] ?? 0)) return false;
    state[curr] = 1;
    path.push(curr);
    curr = next;
  }
  if (curr >= 0 && state[curr] === 1) return false;
  for (const visited of path) state[visited] = 2;
  return true;
}

export function verifyAllLandDrainsToWater(grid: HydrologyGrid): boolean {
  const state = new Uint8Array(grid.originalHeights.length);
  for (let i = 0; i < grid.originalHeights.length; i += 1) {
    if ((grid.originalHeights[i] ?? 0) <= grid.seaLevelM || state[i] === 2) continue;
    if (!traceCellToWater(grid, i, state)) return false;
  }
  return true;
}
