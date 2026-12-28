import { GPU_CULL } from './gpu-visibility.wgsl';
import { type GpuModelSpec, isLowPlant } from './gpu-level.model';

/** Uma malha a desenhar: a versão de onde vêm as cópias e o trecho de índices dela. */
export interface GpuDrawSource {
  readonly slot: number;
  readonly indexCount: number;
  readonly firstIndex: number;
}

/** Alcance "sem limite" em metros (a conta na placa usa o quadrado dele). */
const NO_LIMIT_M = 1e9;
const MODEL_LEVELS_AT = 4;
const KIND = { TALL: 0, LOW_PLANT: 1, STONE: 2 } as const;

function kindOf(model: GpuModelSpec): number {
  if (model.minPx > 0) return KIND.STONE;
  return isLowPlant(model) ? KIND.LOW_PLANT : KIND.TALL;
}

export function packModels(models: readonly GpuModelSpec[]): Uint32Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(models.length * GPU_CULL.MODEL_FLOATS * 4);
  const floats = new Float32Array(buffer);
  const ints = new Uint32Array(buffer);
  let firstLevel = 0;
  for (const [index, model] of models.entries()) {
    const at = index * GPU_CULL.MODEL_FLOATS;
    const reachM = Math.min(model.maxDistanceM, NO_LIMIT_M);
    floats.set([model.heightM, model.centerY, model.radius, reachM], at);
    ints.set(
      [firstLevel, model.levels.length, (model.shadowSlot ?? -1) + 1, kindOf(model)],
      at + MODEL_LEVELS_AT,
    );
    firstLevel += model.levels.length;
  }
  return ints;
}

export function packLevels(models: readonly GpuModelSpec[]): Uint32Array<ArrayBuffer> {
  const levels = models.flatMap((model) => model.levels);
  const buffer = new ArrayBuffer(levels.length * 8);
  const floats = new Float32Array(buffer);
  const ints = new Uint32Array(buffer);
  for (const [index, level] of levels.entries()) {
    floats[index * 2] = level.minPx;
    ints[index * 2 + 1] = level.slot;
  }
  return ints;
}

export function packDraws(draws: readonly GpuDrawSource[]): Uint32Array<ArrayBuffer> {
  return Uint32Array.from(
    draws.flatMap((draw) => [draw.slot, draw.indexCount, draw.firstIndex, 0]),
  );
}
