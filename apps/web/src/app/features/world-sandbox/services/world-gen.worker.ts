import {
  type WorldGenRequest,
  buildWorldGenErrorResponse,
  collectTransferableBuffers,
} from './world-gen.protocol';
import { executeWorldGenRequest } from './world-gen.runner';

addEventListener('message', (event: MessageEvent<WorldGenRequest>) => {
  const request = event.data;
  const startedAt = performance.now();
  try {
    const response = executeWorldGenRequest(request);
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
});
