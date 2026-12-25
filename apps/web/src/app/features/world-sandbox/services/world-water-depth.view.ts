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
  };
}

export function createWaterDepthTextures(
  scene: Scene,
  layout: WorldMapLayout,
  spawnWorker: WaterDepthWorkerFactory = createDepthWorker,
): WaterDepthTextures {
  const near = createLayer(scene, WATER_DEPTH.NEAR, 'world-water-depth-near', false);
  const far = createLayer(scene, WATER_DEPTH.FAR, 'world-water-depth-far', true);
  const worker = spawnWorker();
  const jobs = new Map<number, { layer: DepthLayer; origin: { x: number; z: number } }>();
  let nextId = 1;
  worker?.addEventListener('message', (event: MessageEvent<WaterDepthResult>) => {
    const job = jobs.get(event.data.id);
    if (!job) return;
    jobs.delete(event.data.id);
    job.layer.pendingId = null;
    job.layer.texture.update(event.data.bytes);
    if (event.data.relief) job.layer.relief?.update(event.data.relief);
    const extent = waterGridExtentM(job.layer.grid);
    job.layer.rect.set(job.origin.x, job.origin.z, 1 / extent, job.layer.grid.cellM);
  });
  const request = (layer: DepthLayer, x: number, z: number): void => {
    if (!worker || layer.pendingId !== null) return;
    if (!waterGridNeedsRecenter(layer.grid, layer.origin, x, z)) return;
    const origin = waterGridOrigin(layer.grid, x, z);
    layer.origin = origin;
    const id = nextId;
    nextId += 1;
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
    worker.postMessage(job);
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
      worker?.terminate();
      near.texture.dispose();
      far.texture.dispose();
      far.relief?.dispose();
    },
  };
}
