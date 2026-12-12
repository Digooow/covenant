import type {
  AtlasMapPaintRequest,
  AtlasMapPaintSlice,
  AtlasMapRaster,
} from './world-atlas-map.model';

export const ATLAS_MAP_MAIN_THREAD_BUDGET_MS = 8;

export type AtlasMapWorkerFactory = () => Worker | null;

export const createAtlasMapWorker: AtlasMapWorkerFactory = () =>
  typeof Worker === 'function'
    ? new Worker(new URL('./world-atlas-map.worker', import.meta.url), { type: 'module' })
    : null;

export class AtlasMapPainter {
  private worker: Worker | null = null;
  private frameHandle: number | null = null;

  constructor(private readonly spawnWorker: AtlasMapWorkerFactory = createAtlasMapWorker) {}

  start(raster: AtlasMapRaster, onFrame: () => void): void {
    this.stop();
    onFrame();
    if (raster.done) return;
    const worker = this.spawnWorker();
    if (!worker) {
      this.paintOnMainThread(raster, onFrame);
      return;
    }
    this.worker = worker;
    worker.addEventListener('message', (event: MessageEvent<AtlasMapPaintSlice>) => {
      raster.absorb(event.data);
      if (raster.done) this.releaseWorker();
      this.requestFrame(onFrame);
    });
    worker.addEventListener('error', () => {
      this.releaseWorker();
      this.paintOnMainThread(raster, onFrame);
    });
    const request: AtlasMapPaintRequest = {
      mapId: raster.mapId,
      view: raster.view,
      fromPixel: raster.paintedPixels,
    };
    worker.postMessage(request);
  }

  stop(): void {
    this.releaseWorker();
    if (this.frameHandle !== null) cancelAnimationFrame(this.frameHandle);
    this.frameHandle = null;
  }

  private requestFrame(onFrame: () => void): void {
    if (this.frameHandle !== null) return;
    this.frameHandle = requestAnimationFrame(() => {
      this.frameHandle = null;
      onFrame();
    });
  }

  private paintOnMainThread(raster: AtlasMapRaster, onFrame: () => void): void {
    const step = () => {
      raster.paint(ATLAS_MAP_MAIN_THREAD_BUDGET_MS);
      onFrame();
      this.frameHandle = raster.done ? null : requestAnimationFrame(step);
    };
    this.frameHandle = requestAnimationFrame(step);
  }

  private releaseWorker(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}
