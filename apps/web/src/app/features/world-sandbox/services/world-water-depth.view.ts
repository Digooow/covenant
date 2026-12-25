import type { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { WorldMapLayout } from '@covenant/shared';
import {
  WATER_DEPTH,
  type WaterDepthGrid,
  encodeWaterDepth,
  waterGridExtentM,
  waterGridNeedsRecenter,
  waterGridOrigin,
} from './world-water-depth.model';
import type { WaterDepthJob, WaterDepthResult } from './world-water-depth.worker';
import { createSingleChannelTexture } from './world-red-texture';

/**
 * Texturas da profundidade da água (MEL-72): a grade fina e a larga seguem o jogador e são
 * refeitas no worker quando ele sai do miolo delas. Enquanto a primeira não chega, o mar
 * fica no azul fundo (sem espuma de costa).
 */
export type WaterDepthWorkerFactory = () => Worker | null;

const WATER_DEPTH_RETRY_MS = 5_000;

const createDepthWorker: WaterDepthWorkerFactory = () =>
  typeof Worker === 'function'
    ? new Worker(new URL('./world-water-depth.worker', import.meta.url), { type: 'module' })
    : null;

interface DepthLayer {
  readonly grid: WaterDepthGrid;
  readonly texture: RawTexture;
  /** Relevo acima da água, só na grade larga (reflexo das montanhas). */
  readonly relief: RawTexture | null;
  /** origemX, origemZ, 1/extensão, tamanho da célula: o shader acha a coordenada da textura. */
  readonly rect: Vector4;
  origin: { x: number; z: number } | null;
  pendingId: number | null;
  retryAtMs: number;
}

export interface WaterDepthTextures {
  readonly near: RawTexture;
  readonly far: RawTexture;
  readonly nearRect: Vector4;
  readonly farRect: Vector4;
  /** Altura do chão acima da água na grade larga (mesma área de `farRect`). */
  readonly relief: RawTexture;
  readonly follow: (x: number, z: number) => void;
  readonly dispose: () => void;
}

function grayTexture(scene: Scene, grid: WaterDepthGrid, name: string, fill: number): RawTexture {
  const data = new Uint8Array(grid.cells * grid.cells).fill(fill);
  const texture = createSingleChannelTexture(
    data,
    grid.cells,
    scene,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  texture.name = name;
  texture.wrapU = Texture.CLAMP_ADDRESSMODE;
  texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  return texture;
}

function createLayer(
  scene: Scene,
  grid: WaterDepthGrid,
  name: string,
  withRelief: boolean,
): DepthLayer {
  const deep = Math.round(encodeWaterDepth(WATER_DEPTH.MAX_DEPTH_M / 4) * 255);
  return {
    grid,
    texture: grayTexture(scene, grid, name, deep),
    relief: withRelief ? grayTexture(scene, grid, `${name}-relief`, 0) : null,
    rect: new Vector4(0, 0, 0, grid.cellM),
    origin: null,
    pendingId: null,
    retryAtMs: 0,
  };
}

interface DepthJobEntry {
  readonly layer: DepthLayer;
  readonly origin: { readonly x: number; readonly z: number };
}

function failPendingJobs(
  jobs: Map<number, DepthJobEntry>,
  retryAtMs: number,
  reason: string,
): void {
  for (const job of jobs.values()) {
    job.layer.pendingId = null;
    job.layer.retryAtMs = retryAtMs;
  }
  jobs.clear();
  console.warn(`[WaterDepth] Worker falhou (${reason}); nova tentativa após espera.`);
}

function applyDepthMessage(jobs: Map<number, DepthJobEntry>, data: WaterDepthResult): void {
  const job = jobs.get(data.id);
  if (!job) return;
  jobs.delete(data.id);
  job.layer.pendingId = null;
  job.layer.retryAtMs = 0;
  job.layer.origin = { x: job.origin.x, z: job.origin.z };
  job.layer.texture.update(data.bytes);
  if (data.relief) job.layer.relief?.update(data.relief);
  const extent = waterGridExtentM(job.layer.grid);
  job.layer.rect.set(job.origin.x, job.origin.z, 1 / extent, job.layer.grid.cellM);
}

function dispatchDepthJob(
  worker: Worker,
  layout: WorldMapLayout,
  layer: DepthLayer,
  jobs: Map<number, DepthJobEntry>,
  id: number,
  origin: { readonly x: number; readonly z: number },
  currentMs: number,
): void {
  layer.pendingId = id;
  jobs.set(id, { layer, origin });
  const job: WaterDepthJob = {
    id,
    mapId: layout.mapId,
    originX: origin.x,
    originZ: origin.z,
    cells: layer.grid.cells,
    cellM: layer.grid.cellM,
    waterLevelM: layout.waterLevelM,
    withRelief: layer.relief !== null,
  };
  try {
    worker.postMessage(job);
  } catch (error) {
    jobs.delete(id);
    layer.pendingId = null;
    layer.retryAtMs = currentMs + WATER_DEPTH_RETRY_MS;
    const reason = error instanceof Error ? error.name : 'postMessageError';
    console.warn(`[WaterDepth] Falha ao enviar trabalho ao worker (${reason}).`);
  }
}

export function createWaterDepthTextures(
  scene: Scene,
  layout: WorldMapLayout,
  spawnWorker: WaterDepthWorkerFactory = createDepthWorker,
  now: () => number = () => Date.now(),
): WaterDepthTextures {
  const near = createLayer(scene, WATER_DEPTH.NEAR, 'world-water-depth-near', false);
  const far = createLayer(scene, WATER_DEPTH.FAR, 'world-water-depth-far', true);
  const worker = spawnWorker();
  const jobs = new Map<number, DepthJobEntry>();
  let nextId = 1;
  let disposed = false;

  const onMessage = (event: MessageEvent<WaterDepthResult>): void => {
    if (!disposed) applyDepthMessage(jobs, event.data);
  };
  const onError = (event: Event): void => {
    if (disposed) return;
    const reason = event instanceof ErrorEvent && event.message ? event.message : 'error';
    failPendingJobs(jobs, now() + WATER_DEPTH_RETRY_MS, reason);
  };
  const onMessageError = (): void => {
    if (!disposed) failPendingJobs(jobs, now() + WATER_DEPTH_RETRY_MS, 'messageerror');
  };
  worker?.addEventListener('message', onMessage);
  worker?.addEventListener('error', onError);
  worker?.addEventListener('messageerror', onMessageError);

  const request = (layer: DepthLayer, x: number, z: number): void => {
    const currentMs = now();
    if (disposed || !worker || layer.pendingId !== null || currentMs < layer.retryAtMs) return;
    if (!waterGridNeedsRecenter(layer.grid, layer.origin, x, z)) return;
    const origin = waterGridOrigin(layer.grid, x, z);
    dispatchDepthJob(worker, layout, layer, jobs, nextId, origin, currentMs);
    nextId += 1;
  };
  return {
    near: near.texture,
    far: far.texture,
    nearRect: near.rect,
    farRect: far.rect,
    relief: far.relief ?? far.texture,
    follow: (x, z) => {
      request(near, x, z);
      request(far, x, z);
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      worker?.removeEventListener('message', onMessage);
      worker?.removeEventListener('error', onError);
      worker?.removeEventListener('messageerror', onMessageError);
      jobs.clear();
      near.pendingId = null;
      far.pendingId = null;
      worker?.terminate();
      near.texture.dispose();
      far.texture.dispose();
      far.relief?.dispose();
    },
  };
}
