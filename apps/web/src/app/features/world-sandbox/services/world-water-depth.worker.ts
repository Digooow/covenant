import { type WorldMapId, getWorldMapLayout } from '@covenant/shared';
import { type WaterDepthRequest, fillWaterDepthGrid } from './world-water-depth.model';

/** Worker da profundidade da água (MEL-72): amostra o fundo fora da thread principal. */
export interface WaterDepthJob extends WaterDepthRequest {
  readonly id: number;
  readonly mapId: WorldMapId;
}

export interface WaterDepthResult {
  readonly id: number;
  readonly bytes: Uint8Array;
}

addEventListener('message', (event: MessageEvent<WaterDepthJob>) => {
  const job = event.data;
  const bytes = fillWaterDepthGrid(getWorldMapLayout(job.mapId), job);
  const result: WaterDepthResult = { id: job.id, bytes };
  postMessage(result, { transfer: [bytes.buffer] });
});
