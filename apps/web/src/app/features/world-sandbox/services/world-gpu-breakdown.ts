import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import type {
  WorldGpuBreakdown,
  WorldGpuLayerCost,
} from '../../../core/engine-ports/world-perf.port';

/**
 * Quanto cada camada do mundo custa na placa de vídeo, medido no PC do jogador (só diagnóstico,
 * pedido pelo botão do PerfHUD): mede o tempo de GPU com tudo ligado e depois com uma camada
 * escondida por vez, por menos de um segundo cada, e devolve tudo como estava. A nuvem não tem placa
 * de vídeo, então este é o único jeito de saber onde ir sem adivinhar.
 */
const LAYERS: readonly (readonly [layer: string, pattern: RegExp])[] = [
  ['terreno perto', /^world-chunk/],
  ['terreno de longe', /^world-far/],
  ['grama', /^world-(grass|lawnMat|turf|clover|weeds|seedGrass|broadleaf)/],
  ['flores', /^world-flowers/],
  ['plantas, pedras e árvores', /^world-(scenery|tree|crown|rock|nature)/],
  ['cartazes de longe', /^world-impostors/],
  ['água', /^world-water/],
  ['céu e nuvens', /^world-(sky|cloud)/],
];

const SETTLE_FRAMES = 8;
const SAMPLE_FRAMES = 24;
/** Sem leitura do timer de GPU nesse tempo, o navegador não tem a extensão: desiste. */
const MAX_FRAMES_WITHOUT_READING = 120;
const NS_PER_MS = 1_000_000;

export type GpuFrameReader = () => number;

function observeUntil<T>(
  scene: Scene,
  fallback: T,
  onFrame: (finish: (value: T) => void) => void,
): Promise<T> {
  if (scene.isDisposed) return Promise.resolve(fallback);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: T): void => {
      if (settled) return;
      settled = true;
      scene.onAfterRenderObservable.remove(renderObserver);
      scene.onDisposeObservable.remove(disposeObserver);
      resolve(value);
    };
    const renderObserver = scene.onAfterRenderObservable.add(() => onFrame(finish));
    const disposeObserver = scene.onDisposeObservable.addOnce(() => finish(fallback));
  });
}

function waitFrames(scene: Scene, frames: number): Promise<boolean> {
  let left = frames;
  return observeUntil(scene, false, (finish) => {
    left -= 1;
    if (left <= 0) finish(true);
  });
}

/** Média do tempo de GPU (ms) em alguns quadros, ou null sem timer de GPU ou se a cena fechar. */
async function averageGpuMs(scene: Scene, readNs: GpuFrameReader): Promise<number | null> {
  if (!(await waitFrames(scene, SETTLE_FRAMES)) || scene.isDisposed) return null;
  let sum = 0;
  let samples = 0;
  let frames = 0;
  return observeUntil<number | null>(scene, null, (finish) => {
    frames += 1;
    const ns = readNs();
    if (ns > 0) {
      sum += ns;
      samples += 1;
    }
    const finished = samples >= SAMPLE_FRAMES;
    if (!finished && !(samples === 0 && frames >= MAX_FRAMES_WITHOUT_READING)) return;
    finish(samples > 0 ? sum / samples / NS_PER_MS : null);
  });
}

function hideLayer(scene: Scene, pattern: RegExp): Map<AbstractMesh, boolean> {
  const hidden = new Map<AbstractMesh, boolean>();
  for (const mesh of scene.meshes) {
    if (!pattern.test(mesh.name) || !mesh.isVisible) continue;
    hidden.set(mesh, mesh.isVisible);
    mesh.isVisible = false;
  }
  return hidden;
}

function restoreLayer(hidden: Map<AbstractMesh, boolean>): void {
  for (const [mesh, visible] of hidden) if (!mesh.isDisposed()) mesh.isVisible = visible;
}

const round = (ms: number): number => Math.round(ms * 10) / 10;

export async function measureWorldGpuBreakdown(
  scene: Scene,
  readNs: GpuFrameReader,
): Promise<WorldGpuBreakdown | null> {
  const baseline = await averageGpuMs(scene, readNs);
  if (baseline === null || scene.isDisposed) return null;
  const layers: WorldGpuLayerCost[] = [];
  // Uma camada por vez, em sequência: duas escondidas juntas misturariam as medidas.
  await LAYERS.reduce(async (previous, [layer, pattern]) => {
    await previous;
    if (scene.isDisposed) return;
    const hidden = hideLayer(scene, pattern);
    if (hidden.size === 0) return;
    let without: number | null = null;
    try {
      without = await averageGpuMs(scene, readNs);
    } finally {
      restoreLayer(hidden);
    }
    if (without === null) return;
    layers.push({ layer, meshes: hidden.size, savedMs: round(Math.max(0, baseline - without)) });
  }, Promise.resolve());
  if (scene.isDisposed) return null;
  layers.sort((a, b) => b.savedMs - a.savedMs);
  return { baselineMs: round(baseline), layers };
}
