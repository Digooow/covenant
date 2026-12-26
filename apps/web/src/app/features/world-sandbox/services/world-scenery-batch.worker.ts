import {
  type RawRegionBatchResult,
  type SceneryCatalogSnapshot,
  buildRegionBatchBuffers,
  collectRawBatchTransferables,
} from './world-scenery-batch.model';
import type { FocusPoint } from './world-scenery-focus';
import type { PackedScenery } from './world-scenery-pack.model';

export type SceneryBatchWorkerMessage =
  | { readonly kind: 'setCatalog'; readonly catalog: SceneryCatalogSnapshot }
  | { readonly kind: 'upsertChunk'; readonly id: string; readonly packed: PackedScenery }
  | { readonly kind: 'removeChunk'; readonly id: string }
  | {
      readonly kind: 'buildRegion';
      readonly jobId: number;
      readonly regionKey: string;
      readonly version: number;
      readonly near: boolean;
      readonly focus: FocusPoint | null;
      readonly chunkIds: readonly string[];
    };

export type SceneryBatchWorkerResponse =
  | { readonly kind: 'regionReady'; readonly jobId: number; readonly result: RawRegionBatchResult }
  | {
      readonly kind: 'error';
      readonly jobId: number;
      readonly regionKey: string;
      readonly durationMs: number;
      readonly message: string;
    };

let catalog: SceneryCatalogSnapshot | null = null;
const chunks = new Map<string, PackedScenery>();

function handleBuildRegion(
  msg: Extract<SceneryBatchWorkerMessage, { readonly kind: 'buildRegion' }>,
): void {
  const startedAt = performance.now();
  try {
    if (!catalog) {
      postMessage({
        kind: 'error',
        jobId: msg.jobId,
        regionKey: msg.regionKey,
        durationMs: performance.now() - startedAt,
        message: 'catálogo ausente no worker',
      } satisfies SceneryBatchWorkerResponse);
      return;
    }
    const members: PackedScenery[] = [];
    for (const id of msg.chunkIds) {
      const packed = chunks.get(id);
      if (packed) members.push(packed);
    }
    const result = buildRegionBatchBuffers({
      regionKey: msg.regionKey,
      version: msg.version,
      near: msg.near,
      focus: msg.focus,
      catalog,
      chunks: members,
    });
    const response: SceneryBatchWorkerResponse = { kind: 'regionReady', jobId: msg.jobId, result };
    postMessage(response, { transfer: collectRawBatchTransferables(result) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'erro ao montar região';
    postMessage({
      kind: 'error',
      jobId: msg.jobId,
      regionKey: msg.regionKey,
      durationMs: performance.now() - startedAt,
      message,
    } satisfies SceneryBatchWorkerResponse);
  }
}

addEventListener('message', (event: MessageEvent<SceneryBatchWorkerMessage>) => {
  const msg = event.data;
  if (msg.kind === 'setCatalog') {
    catalog = msg.catalog;
    return;
  }
  if (msg.kind === 'upsertChunk') {
    chunks.set(msg.id, msg.packed);
    return;
  }
  if (msg.kind === 'removeChunk') {
    chunks.delete(msg.id);
    return;
  }
  handleBuildRegion(msg);
});
