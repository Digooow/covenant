import {
  decodeTerrainBlobsIntoPacked,
  fetchTerrainLayerBlob,
} from './world-terrain-texture-decode.util';

export interface TerrainTextureWorkerRequest {
  readonly urls: readonly string[];
  readonly size: number;
}

export type TerrainTextureWorkerResponse =
  | { readonly ok: true; readonly packed: Uint8Array }
  | { readonly ok: false; readonly reason: string };

async function handleRequest(request: TerrainTextureWorkerRequest): Promise<void> {
  try {
    const blobs = await Promise.all(request.urls.map((url) => fetchTerrainLayerBlob(url)));
    const packed = await decodeTerrainBlobsIntoPacked(blobs, request.size);
    const response: TerrainTextureWorkerResponse = { ok: true, packed };
    postMessage(response, { transfer: [packed.buffer] });
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'UnknownError';
    const response: TerrainTextureWorkerResponse = { ok: false, reason };
    postMessage(response);
  }
}

addEventListener('message', (event: MessageEvent<TerrainTextureWorkerRequest>) => {
  void handleRequest(event.data);
});
