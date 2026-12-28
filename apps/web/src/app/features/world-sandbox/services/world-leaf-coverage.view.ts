import '@babylonjs/core/Engines/Extensions/engine.alphaToCoverage';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { Scene } from '@babylonjs/core/scene';

/**
 * Borda macia das folhas recortadas. O antisserrilhado da tela só alisa a borda da malha, e a folha
 * é um cartão recortado por textura. Com a cobertura ligada, o alfa do shader diz quantas das
 * amostras do pixel a folha ocupa: nada de transparência nem de ordenar malhas, e nenhuma malha a
 * mais. Liga uma vez por quadro, antes dos opacos (que saem todos com alfa 1), e desliga antes dos
 * transparentes, que usam o alfa para misturar.
 */
interface CoverageEngine {
  readonly currentSampleCount?: number;
  readonly setAlphaToCoverage?: (enable: boolean) => void;
}

/** Liga no shader da folhagem a borda por cobertura, no lugar do corte seco. */
export const LEAF_COVERAGE_DEFINE = '#define LEAF_COVERAGE';

const WORLD_RENDERING_GROUP = 0;

const coverageOf = (engine: AbstractEngine): CoverageEngine => engine as unknown as CoverageEngine;

/** A tela tem mais de uma amostra por pixel? Sem isso a folha usa o corte seco de sempre. */
export function hasLeafCoverage(scene: Scene): boolean {
  const engine = coverageOf(scene.getEngine());
  return typeof engine.setAlphaToCoverage === 'function' && (engine.currentSampleCount ?? 1) > 1;
}

export function bindLeafCoverage(scene: Scene): { readonly dispose: () => void } {
  if (!hasLeafCoverage(scene)) return { dispose: () => undefined };
  const engine = coverageOf(scene.getEngine());
  const disable = () => engine.setAlphaToCoverage?.(false);
  const observer = scene.onBeforeDrawPhaseObservable.add(() => {
    const group = scene.renderingManager.getRenderingGroup(WORLD_RENDERING_GROUP);
    group.onBeforeTransparentRendering = disable;
    engine.setAlphaToCoverage?.(true);
  });
  return {
    dispose: () => {
      scene.onBeforeDrawPhaseObservable.remove(observer);
      disable();
    },
  };
}
