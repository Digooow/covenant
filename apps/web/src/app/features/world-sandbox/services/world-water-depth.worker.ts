import { type WorldMapId, getWorldMapLayout } from '@covenant/shared';
import { type WaterDepthRequest, fillWaterDepthGrid } from './world-water-depth.model';

/** Worker da profundidade da água (MEL-72): amostra o fundo fora da thread principal. */
export interface WaterDepthJob extends WaterDepthRequest {
  readonly id: number;
  readonly mapId: WorldMapId;
  /** Também guarda o relevo acima da água (só a grade larga). */
  readonly withRelief: boolean;
}

export interface WaterDepthResult {
  readonly id: number;
  readonly bytes: Uint8Array;
  readonly relief: Uint8Array | null;
}

addEventListener('message', (event: MessageEvent<WaterDepthJob>) => {
  const job = event.data;
  const relief = job.withRelief ? new Uint8Array(job.cells * job.cells) : null;
  const bytes = fillWaterDepthGrid(getWorldMapLayout(job.mapId), job, relief ?? undefined);
  const result: WaterDepthResult = { id: job.id, bytes, relief };
  const transfer = relief ? [bytes.buffer, relief.buffer] : [bytes.buffer];
  postMessage(result, { transfer });
});
