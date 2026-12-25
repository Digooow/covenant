import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WATER_DEPTH } from './world-water-depth.model';
import { createWaterDepthTextures } from './world-water-depth.view';
import type { WaterDepthJob, WaterDepthResult } from './world-water-depth.worker';

class FakeWorker {
  readonly listeners = new Map<string, Set<EventListener>>();
  readonly posted: WaterDepthJob[] = [];
  readonly terminate = vi.fn();
  throwOnPost: Error | null = null;

  addEventListener(type: string, listener: EventListener): void {
    const bucket = this.listeners.get(type) ?? new Set<EventListener>();
    bucket.add(listener);
    this.listeners.set(type, bucket);
  }

  removeEventListener(type: string, listener: EventListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  postMessage(job: WaterDepthJob): void {
    if (this.throwOnPost) throw this.throwOnPost;
    this.posted.push(job);
  }

  emit(type: string, event: Event): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

function depthResult(job: WaterDepthJob): WaterDepthResult {
  const size = job.cells * job.cells;
  return {
    id: job.id,
    bytes: new Uint8Array(size).fill(42),
    relief: job.withRelief ? new Uint8Array(size).fill(7) : null,
  };
}

describe('createWaterDepthTextures (MEL-75)', () => {
  const disposables: (() => void)[] = [];
  afterEach(() => {
    vi.restoreAllMocks();
    while (disposables.length > 0) disposables.pop()?.();
  });

  function setup(worker: FakeWorker) {
    let clockMs = 1_000;
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
    const textures = createWaterDepthTextures(
      scene,
      layout,
      () => worker as unknown as Worker,
      () => clockMs,
    );
    disposables.push(() => {
      textures.dispose();
      scene.dispose();
      engine.dispose();
    });
    return {
      textures,
      advanceMs: (ms: number) => {
        clockMs += ms;
      },
    };
  }

  it('só grava origin e atualiza texturas quando o worker responde', () => {
    const worker = new FakeWorker();
    const { textures } = setup(worker);
    const nearUpdate = vi.spyOn(textures.near, 'update');
    const farUpdate = vi.spyOn(textures.far, 'update');
    const reliefUpdate = vi.spyOn(textures.relief, 'update');

    textures.follow(0, 0);
    expect(worker.posted).toHaveLength(2);
    expect(textures.nearRect.z).toBe(0);

    const [nearJob, farJob] = worker.posted;
    if (!nearJob || !farJob) throw new Error('expected 2 depth jobs');
    worker.emit('message', new MessageEvent('message', { data: depthResult(nearJob) }));
    worker.emit('message', new MessageEvent('message', { data: depthResult(farJob) }));

    expect(nearUpdate).toHaveBeenCalledTimes(1);
    expect(farUpdate).toHaveBeenCalledTimes(1);
    expect(reliefUpdate).toHaveBeenCalledTimes(1);
    expect(textures.nearRect.z).toBeCloseTo(1 / (WATER_DEPTH.NEAR.cells * WATER_DEPTH.NEAR.cellM));
    expect(textures.farRect.z).toBeCloseTo(1 / (WATER_DEPTH.FAR.cells * WATER_DEPTH.FAR.cellM));
  });

  it('libera pendingId sem gravar origin quando o worker dispara error ou messageerror', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const worker = new FakeWorker();
    const { textures, advanceMs } = setup(worker);

    textures.follow(0, 0);
    expect(worker.posted).toHaveLength(2);

    worker.emit('error', new ErrorEvent('error', { message: 'worker crashed' }));
    // Dentro do backoff não dispara tempestade de retry
    textures.follow(0, 0);
    expect(worker.posted).toHaveLength(2);

    // Passado o backoff, tenta de novo para a mesma posição porque origin não foi gravado
    advanceMs(5_001);
    textures.follow(0, 0);
    expect(worker.posted).toHaveLength(4);

    worker.emit('messageerror', new MessageEvent('messageerror'));
    advanceMs(5_001);
    textures.follow(0, 0);
    expect(worker.posted).toHaveLength(6);
  });

  it('não trava a fila se postMessage lançar exceção', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const worker = new FakeWorker();
    const { textures, advanceMs } = setup(worker);

    worker.throwOnPost = new Error('detached buffer');
    expect(() => textures.follow(0, 0)).not.toThrow();

    worker.throwOnPost = null;
    textures.follow(0, 0);
    expect(worker.posted).toHaveLength(0);

    advanceMs(5_001);
    textures.follow(0, 0);
    expect(worker.posted).toHaveLength(2);
  });

  it('descarta texturas, remove listeners e ignora mensagens tardias após dispose', () => {
    const worker = new FakeWorker();
    const { textures } = setup(worker);
    const nearUpdate = vi.spyOn(textures.near, 'update');
    const nearDispose = vi.spyOn(textures.near, 'dispose');
    const farDispose = vi.spyOn(textures.far, 'dispose');
    const reliefDispose = vi.spyOn(textures.relief, 'dispose');

    textures.follow(0, 0);
    const firstJob = worker.posted[0];
    if (!firstJob) throw new Error('expected depth job');

    textures.dispose();
    textures.dispose();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(worker.listeners.get('message')?.size ?? 0).toBe(0);
    expect(worker.listeners.get('error')?.size ?? 0).toBe(0);
    expect(worker.listeners.get('messageerror')?.size ?? 0).toBe(0);
    expect(nearDispose).toHaveBeenCalledTimes(1);
    expect(farDispose).toHaveBeenCalledTimes(1);
    expect(reliefDispose).toHaveBeenCalledTimes(1);

    worker.emit('message', new MessageEvent('message', { data: depthResult(firstJob) }));
    expect(nearUpdate).not.toHaveBeenCalled();
  });
});
