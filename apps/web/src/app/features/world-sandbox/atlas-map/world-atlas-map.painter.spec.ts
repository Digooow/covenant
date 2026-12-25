import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout, worldSpawnPosition } from '@covenant/shared';
import { ATLAS_MAP_CONFIG, AtlasMapRaster, nearbyAtlasView } from './world-atlas-map.model';
import { AtlasMapPainter } from './world-atlas-map.painter';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const spawn = worldSpawnPosition(layout);

class FakeWorker extends EventTarget implements Worker {
  onmessage: ((this: Worker, ev: MessageEvent) => unknown) | null = null;
  onmessageerror: ((this: Worker, ev: MessageEvent) => unknown) | null = null;
  onerror: ((this: AbstractWorker, ev: ErrorEvent) => unknown) | null = null;
  readonly requests: { fromPixel: number; toPixel: number }[] = [];
  readonly terminate = vi.fn();
  postMessage(request: { fromPixel: number; toPixel: number }): void {
    this.requests.push(request);
  }
}

function makeSlice(start: number, pixels: number, fill = 42) {
  return {
    start,
    rgba: new Uint8ClampedArray(pixels * ATLAS_MAP_CONFIG.RGBA_STRIDE).fill(fill),
  };
}

function bandOf(worker: FakeWorker): { fromPixel: number; toPixel: number } {
  const first = worker.requests[0];
  if (!first) throw new Error('Worker did not receive a band request.');
  return first;
}

function emitSlice(worker: FakeWorker, start: number, pixels: number, fill = 42): void {
  worker.dispatchEvent(new MessageEvent('message', { data: makeSlice(start, pixels, fill) }));
}

function mockRafQueue(): () => void {
  const queued: FrameRequestCallback[] = [];
  vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
    queued.push(callback);
    return queued.length;
  });
  vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
  return () => {
    const batch = queued.splice(0);
    for (const callback of batch) callback(0);
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AtlasMapPainter recovery', () => {
  it('preserva workers saudáveis e tenta recuperar apenas o restante da faixa que falhou', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const flushRaf = mockRafQueue();
    const spawned = [0, 1, 2, 3].map(() => new FakeWorker());
    let cursor = 0;
    const painter = new AtlasMapPainter(() => spawned[cursor++] ?? null, 3);
    const raster = new AtlasMapRaster(layout, { ...nearbyAtlasView(spawn), pixels: 128 });
    const discardSpy = vi.spyOn(raster, 'discardAbsorbed');
    const frames = vi.fn();

    painter.start(raster, frames);
    // 1ª chamada em start() + 3 workers criados
    expect(discardSpy).toHaveBeenCalledTimes(1);
    const [w0, w1, w2, w1Retry] = spawned;
    if (!w0 || !w1 || !w2 || !w1Retry) throw new Error('Expected 4 fake workers.');
    const band1 = bandOf(w1);

    // w1 entrega parte da faixa e depois falha
    emitSlice(w1, band1.fromPixel, 100, 77);
    w1.dispatchEvent(new Event('error'));

    expect(w1.terminate).toHaveBeenCalledTimes(1);
    expect(w0.terminate).not.toHaveBeenCalled();
    expect(w2.terminate).not.toHaveBeenCalled();
    expect(discardSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      '[AtlasMapPainter] Falha em worker de faixa; tentando recuperar.',
      { fromPixel: band1.fromPixel + 100, toPixel: band1.toPixel },
    );
    expect(bandOf(w1Retry)).toEqual({
      mapId: layout.mapId,
      view: raster.view,
      fromPixel: band1.fromPixel + 100,
      toPixel: band1.toPixel,
    });

    // Todos concluem suas faixas
    const b0 = bandOf(w0);
    const b2 = bandOf(w2);
    emitSlice(w0, b0.fromPixel, b0.toPixel - b0.fromPixel);
    emitSlice(w1Retry, band1.fromPixel + 100, band1.toPixel - (band1.fromPixel + 100));
    emitSlice(w2, b2.fromPixel, b2.toPixel - b2.fromPixel);
    flushRaf();
    expect(raster.done).toBe(true);
    expect(raster.rgba[band1.fromPixel * ATLAS_MAP_CONFIG.RGBA_STRIDE]).toBe(77);
    painter.stop();
  });

  it('ignora mensagens e erros tardios após stop() ou liberação do worker', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const flushRaf = mockRafQueue();
    const workers = [0, 1].map(() => new FakeWorker());
    let cursor = 0;
    const painter = new AtlasMapPainter(() => workers[cursor++] ?? null, 1);
    const raster = new AtlasMapRaster(layout, { ...nearbyAtlasView(spawn), pixels: 4 });
    const frames = vi.fn();

    painter.start(raster, frames);
    const [w0, w1] = workers;
    w0?.dispatchEvent(new MessageEvent('message', { data: makeSlice(0, 1, 99) }));
    w0?.dispatchEvent(new Event('error'));
    const callsAfterFailure = warnSpy.mock.calls.length;

    // Mensagem e erro tardios do worker já liberado
    w0?.dispatchEvent(new MessageEvent('message', { data: makeSlice(1, 3, 123) }));
    w0?.dispatchEvent(new Event('error'));
    expect(warnSpy).toHaveBeenCalledTimes(callsAfterFailure);
    expect(raster.rgba[ATLAS_MAP_CONFIG.RGBA_STRIDE]).toBe(0);

    // Após stop(), até mensagens/erros do substituto são ignorados
    painter.stop();
    const framesAtStop = frames.mock.calls.length;
    w1?.dispatchEvent(new MessageEvent('message', { data: makeSlice(1, 3, 55) }));
    w1?.dispatchEvent(new Event('error'));
    flushRaf();
    expect(raster.done).toBe(false);
    expect(frames).toHaveBeenCalledTimes(framesAtStop);
    expect(warnSpy).toHaveBeenCalledTimes(callsAfterFailure);
  });

  it('finaliza apenas os pixels restantes em fallback quando o substituto também falha', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const flushRaf = mockRafQueue();
    const spawned = [0, 1, 2, 3].map(() => new FakeWorker());
    let cursor = 0;
    const painter = new AtlasMapPainter(() => spawned[cursor++] ?? null, 3);
    const raster = new AtlasMapRaster(layout, { ...nearbyAtlasView(spawn), pixels: 128 });

    painter.start(raster, vi.fn());
    const [w0, w1, w2, w1Retry] = spawned;
    const b0 = w0?.requests[0] ?? { fromPixel: 0, toPixel: 0 };
    const b1 = w1?.requests[0] ?? { fromPixel: 0, toPixel: 0 };
    const b2 = w2?.requests[0] ?? { fromPixel: 0, toPixel: 0 };

    // w0 termina com marcador 111
    w0?.dispatchEvent(
      new MessageEvent('message', {
        data: makeSlice(b0.fromPixel, b0.toPixel - b0.fromPixel, 111),
      }),
    );
    // w1 falha, substituto falha após pintar parte da faixa
    w1?.dispatchEvent(new Event('error'));
    w1Retry?.dispatchEvent(new MessageEvent('message', { data: makeSlice(b1.fromPixel, 16, 222) }));
    w1Retry?.dispatchEvent(new Event('error'));

    // w2 permanece vivo e termina sua faixa
    expect(w2?.terminate).not.toHaveBeenCalled();
    w2?.dispatchEvent(
      new MessageEvent('message', {
        data: makeSlice(b2.fromPixel, b2.toPixel - b2.fromPixel, 155),
      }),
    );

    // Processa o fallback incremental até concluir
    let guard = 0;
    while (!raster.done && guard < 1000) {
      flushRaf();
      guard += 1;
    }

    expect(raster.done).toBe(true);
    // Pixels concluídos pelos workers saudáveis e pelo substituto foram preservados
    expect(raster.rgba[b0.fromPixel * ATLAS_MAP_CONFIG.RGBA_STRIDE]).toBe(111);
    expect(raster.rgba[b1.fromPixel * ATLAS_MAP_CONFIG.RGBA_STRIDE]).toBe(222);
    expect(raster.rgba[b2.fromPixel * ATLAS_MAP_CONFIG.RGBA_STRIDE]).toBe(155);
    // Pixel restante da faixa que falhou foi pintado com opacidade 255
    const fallbackOffset = (b1.fromPixel + 16) * ATLAS_MAP_CONFIG.RGBA_STRIDE;
    expect(raster.rgba[fallbackOffset + 3]).toBe(ATLAS_MAP_CONFIG.OPAQUE);
    painter.stop();
  });
});
