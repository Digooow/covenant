import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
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
  readonly follow: (x: number, z: number) => void;
  readonly dispose: () => void;
}

function createLayer(scene: Scene, grid: WaterDepthGrid, name: string): DepthLayer {
  const deep = Math.round(encodeWaterDepth(WATER_DEPTH.MAX_DEPTH_M / 4) * 255);
  const data = new Uint8Array(grid.cells * grid.cells).fill(deep);
  const texture = RawTexture.CreateLuminanceTexture(
    data,
    grid.cells,
    grid.cells,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  texture.name = name;
  texture.wrapU = Texture.CLAMP_ADDRESSMODE;
  texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  return { grid, texture, rect: new Vector4(0, 0, 0, grid.cellM), origin: null, pendingId: null };
}

export function createWaterDepthTextures(
  scene: Scene,
  layout: WorldMapLayout,
  spawnWorker: WaterDepthWorkerFactory = createDepthWorker,
): WaterDepthTextures {
  const near = createLayer(scene, WATER_DEPTH.NEAR, 'world-water-depth-near');
  const far = createLayer(scene, WATER_DEPTH.FAR, 'world-water-depth-far');
  const worker = spawnWorker();
  const jobs = new Map<number, { layer: DepthLayer; origin: { x: number; z: number } }>();
  let nextId = 1;
  worker?.addEventListener('message', (event: MessageEvent<WaterDepthResult>) => {
    const job = jobs.get(event.data.id);
    if (!job) return;
    jobs.delete(event.data.id);
    job.layer.pendingId = null;
    job.layer.texture.update(event.data.bytes);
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
    };
    worker.postMessage(job);
  };
  return {
    near: near.texture,
    far: far.texture,
    nearRect: near.rect,
    farRect: far.rect,
    follow: (x, z) => {
      request(near, x, z);
      request(far, x, z);
    },
    dispose: () => {
      worker?.terminate();
      near.texture.dispose();
      far.texture.dispose();
    },
  };
}
