import {
  type PhysicsWorkerRequest,
  type PhysicsWorkerResponse,
  type StoredPhysicsChunk,
  executeSpatialQueries,
} from './world-physics-worker.protocol';

const chunks = new Map<string, StoredPhysicsChunk>();

addEventListener('message', (event: MessageEvent<PhysicsWorkerRequest>) => {
  const msg = event.data;
  const startedAt = performance.now();
  try {
    if (msg.kind === 'upsertChunk') {
      chunks.set(msg.id, { heightField: msg.heightField, colliders: msg.colliders });
      return;
    }
    if (msg.kind === 'removeChunk') {
      chunks.delete(msg.id);
      return;
    }
    const results = executeSpatialQueries(chunks, msg.queries);
    postMessage({
      kind: 'queryResult',
      jobId: msg.jobId,
      results,
      durationMs: performance.now() - startedAt,
    } satisfies PhysicsWorkerResponse);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'erro no worker de física';
    postMessage({
      kind: 'error',
      ...(msg.kind === 'queryBatch' ? { jobId: msg.jobId } : {}),
      durationMs: performance.now() - startedAt,
      message,
    } satisfies PhysicsWorkerResponse);
  }
});
