import { executeWithCache } from './world-gen.cache.model';
import { openWorldGenCacheStore, workerScriptVersion } from './world-gen.cache.store';
import {
  type WorldGenRequest,
  buildWorldGenErrorResponse,
  collectTransferableBuffers,
} from './world-gen.protocol';
import { executeWorldGenRequest } from './world-gen.runner';

// Terreno já gerado em visitas anteriores vem do disco do navegador (ver world-gen.cache.model).
const cacheReady = workerScriptVersion(self.location?.href)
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
