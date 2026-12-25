import {
  DEFAULT_WORLD_MAP_ID,
  getWorldMapLayout,
  sampleBiomeWeights,
  sampleSurfaceHeight,
  worldSpawnPosition,
} from '@covenant/shared';
import { executeWithCache } from './world-gen.cache.model';
import { openWorldGenCacheStore, workerScriptVersion } from './world-gen.cache.store';
import {
  type WorldGenRequest,
  buildWorldGenErrorResponse,
  collectTransferableBuffers,
} from './world-gen.protocol';
import { executeWorldGenRequest } from './world-gen.runner';

const FINGERPRINT_OFFSETS: readonly (readonly [dx: number, dz: number])[] = [
  [0, 0],
  [128, 0],
  [0, 128],
  [-256, 192],
];

function computeWorldGenFingerprint(): string {
  const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
  const spawn = worldSpawnPosition(layout);
  const samples = FINGERPRINT_OFFSETS.map(([dx, dz]) => {
    const point = { x: spawn.x + dx, z: spawn.z + dz };
    const biomes = sampleBiomeWeights(layout, point);
    const height = sampleSurfaceHeight(layout, point, biomes).toFixed(3);
    const weights = Object.entries(biomes)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([biome, weight]) => `${biome}=${weight.toFixed(3)}`)
      .join(',');
    return `${height}:${weights}`;
  });
  return `${DEFAULT_WORLD_MAP_ID}|${spawn.x.toFixed(2)},${spawn.y.toFixed(2)},${spawn.z.toFixed(2)}|${samples.join(';')}`;
}

// Terreno já gerado em visitas anteriores vem do disco do navegador (ver world-gen.cache.model).
const cacheReady = workerScriptVersion(
  self.location?.href,
  self.location?.origin,
  computeWorldGenFingerprint(),
)
  .then((version) => openWorldGenCacheStore(version))
  .catch(() => null);

async function handle(request: WorldGenRequest): Promise<void> {
  const startedAt = performance.now();
  try {
    const store = await cacheReady;
    const response = await executeWithCache(request, store, executeWorldGenRequest);
    const transfer = collectTransferableBuffers(response);
    postMessage(response, { transfer });
  } catch (error) {
    // Sem o catch a exceção mataria o worker e o job ficaria sem resposta.
    console.error('[WorldGenWorker] Falha ao gerar job.', {
      kind: request.kind,
      id: request.id,
      error,
    });
    postMessage(buildWorldGenErrorResponse(request, error, startedAt));
  }
}

addEventListener('message', (event: MessageEvent<WorldGenRequest>) => {
  void handle(event.data);
});
