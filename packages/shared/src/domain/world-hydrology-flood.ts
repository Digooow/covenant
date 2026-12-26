export const WORLD_HYDROLOGY = {
  GRID_STEP_M: 32,
  RIVER_ACCUMULATION_THRESHOLD: 6,
  MIN_RIVER_WIDTH_M: 2,
  MAX_RIVER_WIDTH_M: 30,
  RIVER_WIDTH_SCALE: 0.9,
  LAKE_MIN_DEPTH_M: 0.5,
  WATERFALL_SLOPE_THRESHOLD: 0.35,
  MOISTURE_FALLOFF_M: 64,
  MIN_CURRENT_SPEED_MPS: 0.2,
  MAX_CURRENT_SPEED_MPS: 4.5,
  CURRENT_SPEED_SLOPE_SCALE: 8,
  FLAT_EPSILON_M: 1e-4,
} as const;

export interface GridDims {
  readonly width: number;
  readonly height: number;
  readonly cellSizeM: number;
  readonly periodic: boolean;
}

export interface FloodResult {
  readonly filled: Float64Array;
  readonly spill: Float64Array;
  readonly outlets: Uint8Array;
}

export interface FlowResult {
  readonly flowTo: Int32Array;
  readonly accumulation: Uint32Array;
}

export interface LakeResult {
  readonly lakeLevelM: Float64Array;
  readonly lakes: number[];
}

interface MinHeap {
  readonly idx: number[];
  readonly key: number[];
}

const D8_OFFSETS: readonly (readonly [dx: number, dz: number])[] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];

const LEVEL_TOLERANCE_M = 1e-6;

function isHeapLess(heap: MinHeap, a: number, b: number): boolean {
  const ka = heap.key[a] ?? 0;
  const kb = heap.key[b] ?? 0;
  return ka < kb || (ka === kb && (heap.idx[a] ?? 0) < (heap.idx[b] ?? 0));
}

function swapHeap(heap: MinHeap, a: number, b: number): void {
  const ti = heap.idx[a] ?? 0;
  const tk = heap.key[a] ?? 0;
  heap.idx[a] = heap.idx[b] ?? 0;
  heap.key[a] = heap.key[b] ?? 0;
  heap.idx[b] = ti;
  heap.key[b] = tk;
}

function pushHeap(heap: MinHeap, index: number, priority: number): void {
  let pos = heap.idx.length;
  heap.idx.push(index);
  heap.key.push(priority);
  while (pos > 0) {
    const parent = Math.trunc((pos - 1) / 2);
    if (!isHeapLess(heap, pos, parent)) break;
    swapHeap(heap, pos, parent);
    pos = parent;
  }
}

function popHeap(heap: MinHeap): number {
  const top = heap.idx[0] ?? -1;
  const lastIdx = heap.idx.pop() ?? 0;
  const lastKey = heap.key.pop() ?? 0;
  if (heap.idx.length === 0) return top;
  heap.idx[0] = lastIdx;
  heap.key[0] = lastKey;
  let pos = 0;
  const len = heap.idx.length;
  while (pos < len) {
    const left = pos * 2 + 1;
    const right = left + 1;
    let smallest = pos;
    if (left < len && isHeapLess(heap, left, smallest)) smallest = left;
    if (right < len && isHeapLess(heap, right, smallest)) smallest = right;
    if (smallest === pos) break;
    swapHeap(heap, pos, smallest);
    pos = smallest;
  }
  return top;
}

export function wrapGridCoord(coord: number, size: number): number {
  return ((coord % size) + size) % size;
}

export function wrappedCellDelta(raw: number, size: number): number {
  if (raw > 1) return raw - size;
  if (raw < -1) return raw + size;
  return raw;
}

function neighborIndex(dims: GridDims, cx: number, cz: number, dx: number, dz: number): number {
  const nx = dims.periodic ? wrapGridCoord(cx + dx, dims.width) : cx + dx;
  const nz = dims.periodic ? wrapGridCoord(cz + dz, dims.height) : cz + dz;
  if (nx < 0 || nx >= dims.width || nz < 0 || nz >= dims.height) return -1;
  return nz * dims.width + nx;
}

function isBoundaryCell(dims: GridDims, cx: number, cz: number): boolean {
  return (
    !dims.periodic && (cx === 0 || cx === dims.width - 1 || cz === 0 || cz === dims.height - 1)
  );
}

function seedCell(
  heap: MinHeap,
  visited: Uint8Array,
  filled: Float64Array,
  spill: Float64Array,
  index: number,
  height: number,
): void {
  visited[index] = 1;
  filled[index] = height;
  spill[index] = height;
  pushHeap(heap, index, height);
}

function seedOutlets(
  dims: GridDims,
  original: Float64Array,
  filled: Float64Array,
  spill: Float64Array,
  visited: Uint8Array,
  seaLevelM: number,
): MinHeap {
  const heap: MinHeap = { idx: [], key: [] };
  let lowestIdx = 0;
  for (let i = 0; i < original.length; i += 1) {
    const h = original[i] ?? 0;
    if (h < (original[lowestIdx] ?? 0)) lowestIdx = i;
    const isEdge = isBoundaryCell(dims, i % dims.width, Math.trunc(i / dims.width));
    if (h <= seaLevelM || isEdge) seedCell(heap, visited, filled, spill, i, h);
  }
  if (heap.idx.length === 0 && original.length > 0) {
    seedCell(heap, visited, filled, spill, lowestIdx, original[lowestIdx] ?? 0);
  }
  return heap;
}

export function runPriorityFlood(
  dims: GridDims,
  original: Float64Array,
  seaLevelM: number,
): FloodResult {
  const total = original.length;
  const filled = new Float64Array(total);
  const spill = new Float64Array(total);
  const visited = new Uint8Array(total);
  const heap = seedOutlets(dims, original, filled, spill, visited, seaLevelM);
  const outlets = new Uint8Array(visited);
  while (heap.idx.length > 0) {
    const curr = popHeap(heap);
    const currFill = filled[curr] ?? 0;
    const currSpill = spill[curr] ?? 0;
    const cx = curr % dims.width;
    const cz = Math.trunc(curr / dims.width);
    for (const [dx, dz] of D8_OFFSETS) {
      const next = neighborIndex(dims, cx, cz, dx, dz);
      if (next < 0 || visited[next] === 1) continue;
      visited[next] = 1;
      const nh = original[next] ?? 0;
      const nextFill = nh > currFill ? nh : currFill + WORLD_HYDROLOGY.FLAT_EPSILON_M;
      filled[next] = nextFill;
      spill[next] = Math.max(nh, currSpill);
      pushHeap(heap, next, nextFill);
    }
  }
  return { filled, spill, outlets };
}

function steepestDownhill(dims: GridDims, filled: Float64Array, cell: number): number {
  const cx = cell % dims.width;
  const cz = Math.trunc(cell / dims.width);
  const h = filled[cell] ?? 0;
  let best = -1;
  let bestSlope = -1;
  let bestHeight = Number.POSITIVE_INFINITY;
  for (const [dx, dz] of D8_OFFSETS) {
    const next = neighborIndex(dims, cx, cz, dx, dz);
    if (next < 0) continue;
    const nh = filled[next] ?? 0;
    if (nh >= h) continue;
    const slope = (h - nh) / (Math.hypot(dx, dz) * dims.cellSizeM);
    const betterTie =
      slope === bestSlope && (nh < bestHeight || (nh === bestHeight && next < best));
    if (slope > bestSlope || betterTie) {
      best = next;
      bestSlope = slope;
      bestHeight = nh;
    }
  }
  return best;
}

export function buildFlowAndAccumulation(dims: GridDims, flooded: FloodResult): FlowResult {
  const total = flooded.filled.length;
  const flowTo = new Int32Array(total).fill(-1);
  const order: number[] = [];
  for (let i = 0; i < total; i += 1) {
    order.push(i);
    if (flooded.outlets[i] === 0) flowTo[i] = steepestDownhill(dims, flooded.filled, i);
  }
  order.sort((a, b) => (flooded.filled[b] ?? 0) - (flooded.filled[a] ?? 0) || b - a);
  const accumulation = new Uint32Array(total).fill(1);
  for (const cell of order) {
    const target = flowTo[cell] ?? -1;
    if (target >= 0) accumulation[target] = (accumulation[target] ?? 0) + (accumulation[cell] ?? 0);
  }
  return { flowTo, accumulation };
}

function floodLakeBasin(
  dims: GridDims,
  candidate: Uint8Array,
  seen: Uint8Array,
  spill: Float64Array,
  start: number,
): { readonly cells: number[]; readonly level: number } {
  const queue: number[] = [start];
  seen[start] = 1;
  const refLevel = spill[start] ?? 0;
  let minLevel = refLevel;
  for (let head = 0; head < queue.length; head += 1) {
    const curr = queue[head] ?? 0;
    minLevel = Math.min(minLevel, spill[curr] ?? minLevel);
    const cx = curr % dims.width;
    const cz = Math.trunc(curr / dims.width);
    for (const [dx, dz] of D8_OFFSETS) {
      const next = neighborIndex(dims, cx, cz, dx, dz);
      if (next < 0 || seen[next] === 1 || candidate[next] === 0) continue;
      if (Math.abs((spill[next] ?? 0) - refLevel) > LEVEL_TOLERANCE_M) continue;
      seen[next] = 1;
      queue.push(next);
    }
  }
  return { cells: queue, level: minLevel };
}

export function detectLakes(
  dims: GridDims,
  original: Float64Array,
  spill: Float64Array,
  seaLevelM: number,
): LakeResult {
  const total = original.length;
  const candidate = new Uint8Array(total);
  const lakeLevelM = new Float64Array(total).fill(Number.NaN);
  for (let i = 0; i < total; i += 1) {
    const h = original[i] ?? 0;
    if (h > seaLevelM && (spill[i] ?? h) - h >= WORLD_HYDROLOGY.LAKE_MIN_DEPTH_M) candidate[i] = 1;
  }
  const seen = new Uint8Array(total);
  const lakes: number[] = [];
  for (let i = 0; i < total; i += 1) {
    if (candidate[i] === 0 || seen[i] === 1) continue;
    const basin = floodLakeBasin(dims, candidate, seen, spill, i);
    for (const cell of basin.cells) {
      lakeLevelM[cell] = basin.level;
      lakes.push(cell);
    }
  }
  lakes.sort((a, b) => a - b);
  return { lakeLevelM, lakes };
}
