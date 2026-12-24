import {
  ATLAS_MAP_CONFIG,
  type AtlasMapPaintRequest,
  type AtlasMapPaintSlice,
  type AtlasMapRaster,
} from './world-atlas-map.model';

const ATLAS_MAP_MAIN_THREAD_BUDGET_MS = 8;
/** Teto de workers do mapa: os núcleos que sobram com o jogo rodando atrás do mapa. */
const ATLAS_MAP_MAX_WORKERS = 6;
/** Núcleos deixados para a thread principal, a GPU do navegador e os workers do mundo. */
const ATLAS_MAP_RESERVED_CORES = 2;
/** Faixa mínima por worker: abaixo disso, abrir outro worker custa mais do que pinta. */
const ATLAS_MAP_MIN_BAND_PIXELS = 4_096;

export type AtlasMapWorkerFactory = () => Worker | null;

const createAtlasMapWorker: AtlasMapWorkerFactory = () =>
  typeof Worker === 'function'
    ? new Worker(new URL('./world-atlas-map.worker', import.meta.url), { type: 'module' })
    : null;

export function atlasMapWorkerCount(cores?: number | null): number {
  const available = cores ?? globalThis.navigator?.hardwareConcurrency ?? 2;
  if (!Number.isFinite(available)) return 1;
  const spare = Math.floor(available) - ATLAS_MAP_RESERVED_CORES;
  return Math.max(1, Math.min(ATLAS_MAP_MAX_WORKERS, spare));
}

type BandRequest = AtlasMapPaintRequest & { readonly toPixel: number };

/**
 * Pinta o mapa em faixas, uma por worker, em paralelo: o mundo inteiro (288 × 288 pixels, cada
 * um com relevo e bioma do planeta) levava ~10 s num worker só e ficava pela metade na tela.
 */
export class AtlasMapPainter {
  private workers: Worker[] = [];
  private frameHandle: number | null = null;

  constructor(
    private readonly spawnWorker: AtlasMapWorkerFactory = createAtlasMapWorker,
    private readonly workerCount: number = atlasMapWorkerCount(),
  ) {}

  start(raster: AtlasMapRaster, onFrame: () => void): void {
    this.stop();
    onFrame();
    if (raster.done) return;
    raster.discardAbsorbed();
    const from = raster.paintedPixels;
    const left = raster.totalPixels - from;
    const bands = Math.ceil(left / ATLAS_MAP_MIN_BAND_PIXELS);
    const wanted = Math.max(1, Math.min(this.workerCount, bands));
    for (let i = 0; i < wanted; i += 1) {
      const worker = this.spawnWorker();
      if (!worker) break;
      this.workers.push(worker);
    }
    if (this.workers.length === 0) {
      this.paintOnMainThread(raster, onFrame);
      return;
    }
    const band = Math.ceil(left / this.workers.length);
    for (const [index, worker] of [...this.workers].entries()) {
      const fromPixel = from + index * band;
      const toPixel = Math.min(raster.totalPixels, fromPixel + band);
      const request: BandRequest = { mapId: raster.mapId, view: raster.view, fromPixel, toPixel };
      this.paintBand(worker, raster, request, onFrame);
    }
  }

  stop(): void {
    this.releaseWorkers();
    if (this.frameHandle !== null) cancelAnimationFrame(this.frameHandle);
    this.frameHandle = null;
  }

  private paintBand(
    worker: Worker,
    raster: AtlasMapRaster,
    request: BandRequest,
    onFrame: () => void,
  ): void {
    worker.addEventListener('message', (event: MessageEvent<AtlasMapPaintSlice>) => {
      raster.absorb(event.data);
      const sliceEnd = event.data.start + event.data.rgba.length / ATLAS_MAP_CONFIG.RGBA_STRIDE;
      if (sliceEnd >= request.toPixel) this.releaseWorker(worker);
      if (raster.done) this.releaseWorkers();
      this.requestFrame(onFrame);
    });
    worker.addEventListener('error', () => {
      this.releaseWorkers();
      raster.discardAbsorbed();
      this.paintOnMainThread(raster, onFrame);
    });
    worker.postMessage(request);
  }

  private requestFrame(onFrame: () => void): void {
    if (this.frameHandle !== null) return;
    this.frameHandle = requestAnimationFrame(() => {
      this.frameHandle = null;
      onFrame();
    });
  }

  private paintOnMainThread(raster: AtlasMapRaster, onFrame: () => void): void {
    if (this.frameHandle !== null) cancelAnimationFrame(this.frameHandle);
    const step = () => {
      raster.paint(ATLAS_MAP_MAIN_THREAD_BUDGET_MS);
      onFrame();
      this.frameHandle = raster.done ? null : requestAnimationFrame(step);
    };
    this.frameHandle = requestAnimationFrame(step);
  }

  private releaseWorker(worker: Worker): void {
    const index = this.workers.indexOf(worker);
    if (index < 0) return;
    worker.terminate();
    this.workers.splice(index, 1);
  }

  private releaseWorkers(): void {
    for (const worker of this.workers) worker.terminate();
    this.workers = [];
  }
}
