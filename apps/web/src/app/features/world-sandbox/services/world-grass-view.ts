import type { GrassFieldState } from './world-grass-field.state';
import type { WorldLoadCount } from './world-load-gate.model';
import { type WorldViewWedge, isRectInView } from './world-view-wedge.model';

type GrassViewState = Pick<GrassFieldState, 'cachedWanted' | 'tiles' | 'dirtySectors'>;

/**
 * Tiles de grama na tela já desenhados (guardados e já na malha do setor). A
 * borda de cada anel, onde a grama nasce aos poucos, fica de fora: lá ela entra
 * com transição de propósito. Um tile já desenhado continua contando como pronto
 * quando o setor dele entra na fila para remontar por causa de um vizinho novo
 * na borda: a malha antiga continua na tela com ele. Contar esses como crus abria
 * a tela de carregamento a cada poucos segundos andando.
 */
export function grassReadinessInView(state: GrassViewState, view: WorldViewWedge): WorldLoadCount {
  let total = 0;
  let done = 0;
  for (const { ring, entries } of state.cachedWanted) {
    const { tileM } = ring.profile.grid;
    const limitM = ring.profile.radiusM - tileM;
    for (const entry of entries) {
      if (entry.distance > limitM) continue;
      const minX = entry.tile.tx * tileM;
      const minZ = entry.tile.tz * tileM;
      if (!isRectInView(view, { minX, minZ, maxX: minX + tileM, maxZ: minZ + tileM })) continue;
      total += 1;
      const stored = state.tiles.get(entry.key);
      if (stored && (stored.drawn === true || !state.dirtySectors.has(stored.sectorKey))) done += 1;
    }
  }
  return { done, total };
}
