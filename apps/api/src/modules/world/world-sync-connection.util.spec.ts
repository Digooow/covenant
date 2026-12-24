import {
  WORLD_SYNC_LIMITS,
  type WorldMapId,
  getWorldMapLayout,
} from '@covenant/shared';
import type { WorldSocketAccount } from './world-socket-session.resolver';
import {
  WORLD_RATE_WINDOW_MS,
  claimLastPositionSaveSlot,
  claimPresencePersistSlot,
  connectionPositionOf,
  createWorldSyncConnection,
  hasAnotherConnectionOnMap,
  isWorldConnectionRateLimited,
  markTeleportedConnection,
} from './world-sync-connection.util';

const account: WorldSocketAccount = {
  accountId: 'acc-1',
  username: 'Viajante',
  role: 'PLAYER',
};
const mapId: WorldMapId = 'atlas';

function connectionAt(nowMs: number) {
  return createWorldSyncConnection({
    account,
    mapId,
    layout: getWorldMapLayout(mapId),
    position: { x: 1, y: 0, z: 2 },
    nowMs,
  });
}

describe('world-sync-connection.util', () => {
  it('cria a conexão com âncora inicial e janelas zeradas no instante atual', () => {
    const connection = connectionAt(500);
    expect(connection.anchor).toEqual({
      seq: 0,
      position: { x: 1, y: 0, z: 2 },
      serverTimeMs: 500,
    });
    expect(connection.lastPersistMs).toBe(500);
    expect(connection.lastPositionSavedMs).toBe(500);
    expect(connection.movesInWindow).toBe(0);
  });

  it('limita movimentos por janela e reinicia a contagem na janela seguinte', () => {
    const connection = connectionAt(0);
    const verdicts = Array.from(
      { length: WORLD_SYNC_LIMITS.MAX_MOVES_PER_SECOND + 1 },
      () => isWorldConnectionRateLimited(connection, 10),
    );
    expect(verdicts.at(-1)).toBe(true);
    expect(verdicts.slice(0, -1).every((limited) => !limited)).toBe(true);
    expect(isWorldConnectionRateLimited(connection, WORLD_RATE_WINDOW_MS)).toBe(
      false,
    );
    expect(connection.movesInWindow).toBe(1);
  });

  it('só libera persistência de presença após o intervalo configurado', () => {
    const connection = connectionAt(0);
    const interval = WORLD_SYNC_LIMITS.PRESENCE_PERSIST_INTERVAL_MS;
    expect(claimPresencePersistSlot(connection, interval - 1)).toBe(false);
    expect(claimPresencePersistSlot(connection, interval)).toBe(true);
    expect(connection.lastPersistMs).toBe(interval);
  });

  it('só libera gravação da última posição após o intervalo configurado', () => {
    const connection = connectionAt(0);
    const interval = WORLD_SYNC_LIMITS.LAST_POSITION_PERSIST_INTERVAL_MS;
    expect(claimLastPositionSaveSlot(connection, interval - 1)).toBe(false);
    expect(claimLastPositionSaveSlot(connection, interval)).toBe(true);
    expect(connection.lastPositionSavedMs).toBe(interval);
  });

  it('detecta outra aba da mesma conta no mesmo mapa', () => {
    const connections = [connectionAt(0)];
    expect(hasAnotherConnectionOnMap(connections, 'acc-1', mapId)).toBe(true);
    expect(hasAnotherConnectionOnMap(connections, 'acc-2', mapId)).toBe(false);
    expect(hasAnotherConnectionOnMap([], 'acc-1', mapId)).toBe(false);
  });

  it('expõe a posição autoritativa como cópia, ou null sem conexão', () => {
    const connection = connectionAt(0);
    const where = connectionPositionOf(connection);
    expect(where).toMatchObject({
      accountId: 'acc-1',
      mapId,
      position: { x: 1, y: 0, z: 2 },
    });
    if (where) (where.position as { x: number }).x = 99;
    expect(connection.anchor.position.x).toBe(1);
    expect(connectionPositionOf(undefined)).toBeNull();
  });

  it('marca o teleporte como parado e já gravado', () => {
    const connection = connectionAt(0);
    connection.lastLocomotion = 'run';
    connection.lastYawRad = 1.2;
    markTeleportedConnection(connection, 900);
    expect(connection.lastLocomotion).toBe('idle');
    expect(connection.lastYawRad).toBe(0);
    expect(connection.lastPersistMs).toBe(900);
    expect(connection.lastPositionSavedMs).toBe(900);
  });
});
