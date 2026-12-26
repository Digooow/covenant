import { measureWorldPerfSpan } from '../../../core/engine-ports/world-perf.port';
import type { StreamerState } from './world-chunk-streamer.model';
import { type NatureKit, releaseNatureKitCpuGeometry } from './world-nature-kit.util';
import { prepareSceneryFootprints } from './world-scenery-footprint.view';

/**
 * Chegou o kit da natureza: mede os troncos e pedras dos modelos (uma vez, atrás
 * do carregamento) e pede para os pedaços perto refazerem os colisores com eles,
 * em vez dos cilindros dos primitivos.
 */
export function refitSceneryColliders(
  state: Pick<StreamerState, 'loaded'>,
  kit: NatureKit,
): number {
  measureWorldPerfSpan('world:scenery-footprints', () => prepareSceneryFootprints(kit));
  releaseNatureKitCpuGeometry(kit);
  let refits = 0;
  for (const chunk of state.loaded.values()) {
    if (!chunk.hasSceneryColliders) continue;
    chunk.hasSceneryColliders = false;
    refits += 1;
  }
  return refits;
}
