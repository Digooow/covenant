import {
  ATLAS_MAP_CONFIG,
  type AtlasMapPaintRequest,
  type AtlasMapPaintSlice,
  AtlasMapRaster,
} from './world-atlas-map.model';
import { getWorldMapLayout } from '@covenant/shared';

const ATLAS_MAP_MAIN_THREAD_BUDGET_MS = 8;
/** Teto de workers do mapa: os núcleos que sobram com o jogo rodando atrás do mapa. */
const ATLAS_MAP_MAX_WORKERS = 6;
/** Núcleos deixados para a thread principal, a GPU do navegador e os workers do mundo. */
const ATLAS_MAP_RESERVED_CORES = 2;
/** Faixa mínima por worker: abaixo disso, abrir outro worker custa mais do que pinta. */
const ATLAS_MAP_MIN_BAND_PIXELS = 4_096;
/** Tentativas extras por faixa quando um worker falha antes de concluir. */
const MAX_BAND_RETRIES = 1;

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

interface BandState {
  readonly fromPixel: number;
  nextPixel: number;
  readonly toPixel: number;
  readonly retries: number;
}

interface FallbackBand {
  nextPixel: number;
  readonly toPixel: number;
  scratch: AtlasMapRaster | null;
}

type BandRequest = AtlasMapPaintRequest & { readonly toPixel: number };

/**
 * Pinta o mapa em faixas, uma por worker, em paralelo: o mundo inteiro (288 × 288 pixels, cada
 * um com relevo e bioma do planeta) levava ~10 s num worker só e ficava pela metade na tela.
 */
export class AtlasMapPainter {
  private workers: Worker[] = [];
  private fallbackQueue: FallbackBand[] = [];
  private frameHandle: number | null = null;
  private fallbackHandle: number | null = null;
  private session = 0;

  constructor(
    private readonly spawnWorker: AtlasMapWorkerFactory = createAtlasMapWorker,
    private readonly workerCount: number = atlasMapWorkerCount(),
  ) {}

  start(raster: AtlasMapRaster, onFrame: () => void): void {
    this.stop();
    const session = this.session;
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
      this.paintOnMainThread(raster, onFrame, session);
      return;
    }
    const bandSize = Math.ceil(left / this.workers.length);
    for (const [index, worker] of this.workers.entries()) {
      const fromPixel = from + index * bandSize;
      const toPixel = Math.min(raster.totalPixels, fromPixel + bandSize);
      const band: BandState = { fromPixel, nextPixel: fromPixel, toPixel, retries: 0 };
      this.attachBandWorker(worker, raster, band, onFrame, session);
    }
  }

  stop(): void {
    this.session += 1;
    this.fallbackQueue = [];
    this.releaseWorkers();
    if (this.frameHandle !== null) cancelAnimationFrame(this.frameHandle);
    if (this.fallbackHandle !== null) cancelAnimationFrame(this.fallbackHandle);
    this.frameHandle = null;
    this.fallbackHandle = null;
  }

  private attachBandWorker(
    worker: Worker,
    raster: AtlasMapRaster,
    band: BandState,
    onFrame: () => void,
    session: number,
  ): void {
    worker.addEventListener('message', (event: MessageEvent<AtlasMapPaintSlice>) => {
      this.handleWorkerMessage(worker, event.data, raster, band, onFrame, session);
    });
    worker.addEventListener('error', () => {
      this.handleWorkerError(worker, raster, band, onFrame, session);
    });
    const request: BandRequest = {
      mapId: raster.mapId,
      view: raster.view,
      fromPixel: band.fromPixel,
      toPixel: band.toPixel,
    };
    worker.postMessage(request);
  }

  private handleWorkerMessage(
    worker: Worker,
    slice: AtlasMapPaintSlice,
    raster: AtlasMapRaster,
    band: BandState,
    onFrame: () => void,
    session: number,
  ): void {
    if (session !== this.session || !this.workers.includes(worker)) return;
    const pixelCount = slice.rgba.length / ATLAS_MAP_CONFIG.RGBA_STRIDE;
    if (pixelCount <= 0) return;
    raster.absorb(slice);
    const sliceEnd = Math.min(band.toPixel, slice.start + pixelCount);
    band.nextPixel = Math.max(band.nextPixel, sliceEnd);
    if (band.nextPixel >= band.toPixel) this.releaseWorker(worker);
    if (raster.done) this.releaseWorkers();
    this.requestFrame(onFrame, session);
  }

  private handleWorkerError(
    worker: Worker,
    raster: AtlasMapRaster,
    band: BandState,
    onFrame: () => void,
    session: number,
  ): void {
    if (session !== this.session || !this.workers.includes(worker)) return;
    this.releaseWorker(worker);
    console.warn('[AtlasMapPainter] Falha em worker de faixa; tentando recuperar.', {
      fromPixel: band.nextPixel,
      toPixel: band.toPixel,
    });
    if (band.nextPixel >= band.toPixel) return;
    if (band.retries < MAX_BAND_RETRIES) {
      const replacement = this.spawnWorker();
      if (replacement && replacement !== worker && !this.workers.includes(replacement)) {
        this.workers.push(replacement);
        const retryBand: BandState = {
          fromPixel: band.nextPixel,
          nextPixel: band.nextPixel,
          toPixel: band.toPixel,
          retries: band.retries + 1,
        };
        this.attachBandWorker(replacement, raster, retryBand, onFrame, session);
        return;
      }
    }
    this.enqueueFallback(band, raster, onFrame, session);
  }

  private enqueueFallback(
    band: BandState,
    raster: AtlasMapRaster,
    onFrame: () => void,
    session: number,
  ): void {
    this.fallbackQueue.push({
      nextPixel: band.nextPixel,
      toPixel: band.toPixel,
      scratch: null,
    });
    this.scheduleFallback(raster, onFrame, session);
  }

  private scheduleFallback(raster: AtlasMapRaster, onFrame: () => void, session: number): void {
    if (this.fallbackHandle !== null) return;
    let completed = false;
    const handle = requestAnimationFrame(() => {
      completed = true;
      this.fallbackHandle = null;
      if (session !== this.session) return;
      this.paintFallbackBudget(raster);
      onFrame();
      if (raster.done) {
        this.fallbackQueue = [];
        this.releaseWorkers();
        return;
      }
      if (this.fallbackQueue.length > 0) this.scheduleFallback(raster, onFrame, session);
    });
    if (!completed) this.fallbackHandle = handle;
  }

  private paintFallbackBudget(raster: AtlasMapRaster): void {
    const deadline = performance.now() + ATLAS_MAP_MAIN_THREAD_BUDGET_MS;
    while (this.fallbackQueue.length > 0) {
      const band = this.fallbackQueue[0];
      if (!band) return;
      this.paintFallbackBand(band, raster, deadline);
      if (band.nextPixel >= band.toPixel) this.fallbackQueue.shift();
      if (performance.now() >= deadline) return;
    }
  }

  private paintFallbackBand(band: FallbackBand, target: AtlasMapRaster, deadline: number): void {
    band.scratch ??= new AtlasMapRaster(getWorldMapLayout(target.mapId), target.view);
    const scratch = band.scratch;
    scratch.skipTo(band.nextPixel);
    while (band.nextPixel < band.toPixel) {
      const start = band.nextPixel;
      const count = Math.min(ATLAS_MAP_CONFIG.CLOCK_CHECK_EVERY_PIXELS, band.toPixel - start);
      scratch.paintPixels(count);
      const end = start + count;
      const rgba = scratch.rgba.slice(
        start * ATLAS_MAP_CONFIG.RGBA_STRIDE,
        end * ATLAS_MAP_CONFIG.RGBA_STRIDE,
      );
      target.absorb({ start, rgba });
      band.nextPixel = end;
      if (performance.now() >= deadline) return;
    }
  }

  private requestFrame(onFrame: () => void, session: number): void {
    if (this.frameHandle !== null) return;
    let completed = false;
    const handle = requestAnimationFrame(() => {
      completed = true;
      this.frameHandle = null;
      if (session !== this.session) return;
      onFrame();
    });
    if (!completed) this.frameHandle = handle;
  }

  private paintOnMainThread(raster: AtlasMapRaster, onFrame: () => void, session: number): void {
    if (this.frameHandle !== null) cancelAnimationFrame(this.frameHandle);
    const step = () => {
      if (session !== this.session) return;
      raster.paint(ATLAS_MAP_MAIN_THREAD_BUDGET_MS);
      onFrame();
      this.frameHandle = raster.done ? null : requestAnimationFrame(step);
    };
    let completed = false;
    const handle = requestAnimationFrame(() => {
      completed = true;
      step();
    });
    if (!completed) this.frameHandle = handle;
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
