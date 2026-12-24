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

function waitFrames(scene: Scene, frames: number): Promise<void> {
  return new Promise((resolve) => {
    let left = frames;
    const observer = scene.onAfterRenderObservable.add(() => {
      left -= 1;
      if (left > 0) return;
      scene.onAfterRenderObservable.remove(observer);
      resolve();
    });
  });
}

/** Média do tempo de GPU (ms) em alguns quadros, ou null sem timer de GPU. */
async function averageGpuMs(scene: Scene, readNs: GpuFrameReader): Promise<number | null> {
  await waitFrames(scene, SETTLE_FRAMES);
  return new Promise((resolve) => {
    let sum = 0;
    let samples = 0;
    let frames = 0;
    const observer = scene.onAfterRenderObservable.add(() => {
      frames += 1;
      const ns = readNs();
      if (ns > 0) {
        sum += ns;
        samples += 1;
      }
      const finished = samples >= SAMPLE_FRAMES;
      if (!finished && !(samples === 0 && frames >= MAX_FRAMES_WITHOUT_READING)) return;
      scene.onAfterRenderObservable.remove(observer);
      resolve(samples > 0 ? sum / samples / NS_PER_MS : null);
    });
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
  if (baseline === null) return null;
  const layers: WorldGpuLayerCost[] = [];
  // Uma camada por vez, em sequência: duas escondidas juntas misturariam as medidas.
  await LAYERS.reduce(async (previous, [layer, pattern]) => {
    await previous;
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
  layers.sort((a, b) => b.savedMs - a.savedMs);
  return { baselineMs: round(baseline), layers };
}
