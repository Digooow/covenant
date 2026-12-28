import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import type { SceneryBatcherFactory } from '../services/world-chunk-streamer.model';
import type { GrassTileSink } from '../services/world-grass-field.state';
import { type NatureKit, loadNatureKit } from '../services/world-nature-kit.view';
import type { FixedRegion } from '../services/world-region-scenery';
import type { WorldShadows } from '../services/world-shadows.view';
import { GpuGrassView } from './gpu-grass.view';
import { loadGpuNatureKit } from './gpu-nature-levels';
import { GpuSceneryStore } from './gpu-scenery.batcher';
import { GpuSceneryView } from './gpu-scenery.view';
import { gpuWorldEngine } from './gpu-world-switch.util';
import { GpuWorldView } from './gpu-world.view';

/** Como o mundo desenha as plantas e a grama: pelos lotes de sempre ou pela placa (doc 41). */
export interface WorldNatureDrawing {
  readonly loadKit: (scene: Scene, tier: HardwareTier) => Promise<NatureKit>;
  readonly createBatcher?: SceneryBatcherFactory;
  readonly grass?: GrassTileSink;
  readonly dispose: () => void;
}

const USUAL_DRAWING: WorldNatureDrawing = { loadKit: loadNatureKit, dispose: () => undefined };

/** Escolhe o desenhista: a placa só com a chave `?desenho=placa` e WebGPU; senão, o de sempre. */
export function createNatureDrawing(
  scene: Scene,
  shadows: Pick<WorldShadows, 'cast' | 'remove'>,
  fixedRegion: FixedRegion | null,
): WorldNatureDrawing {
  const engine = gpuWorldEngine(scene.getEngine());
  if (!engine) return USUAL_DRAWING;
  const host = { scene, engine, cast: shadows.cast, removeShadow: shadows.remove };
  const scenery = new GpuSceneryView(host);
  const grass = new GpuGrassView(host);
  const world = new GpuWorldView(scene, engine, [scenery, grass]);
  const store = new GpuSceneryStore({
    pages: scenery.pages,
    get catalog() {
      return scenery.catalog;
    },
    useNature: (kit) => scenery.useNature(kit),
    setFocus: (x, z) => world.setFocus(x, z),
  });
  fixedRegion?.drawWith(store);
  console.info('[GpuWorld] A placa escolhe o que aparece (?desenho=placa).');
  return {
    loadKit: loadGpuNatureKit,
    createBatcher: (nature) => store.createBatcher(nature),
    grass,
    dispose: () => world.dispose(),
  };
}
