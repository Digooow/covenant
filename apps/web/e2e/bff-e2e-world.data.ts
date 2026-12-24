import type { Page } from '@playwright/test';
import {
  DEFAULT_WORLD_MAP_ID,
  WORLD_SYNC_SOCKET_EVENTS,
  type WorldAvatarState,
  type WorldMoveIntent,
  type WorldTeleportRequest,
  getWorldMapLayout,
  resolveTeleportLanding,
  worldSpawnPosition,
} from '@covenant/shared';
import { WORLD_TEST_TIMEOUT_MS } from './software-webgl.constants';

const WORLD_SYNC_NS = '/ws/world-sync';
const WORLD_SYNC_EVENT_PREFIX = `42${WORLD_SYNC_NS},`;
/**
 * Este servidor falso não envia pings; o cliente derruba a conexão após `pingInterval + pingTimeout`.
 * O intervalo passa do limite do teste mais longo para a sessão não cair em modo solo no meio dele.
 */
const HANDSHAKE_PING_INTERVAL_MS = WORLD_TEST_TIMEOUT_MS * 2;
const REMOTE_PEER_ID = '550e8400-e29b-41d4-a716-446655440099';

function encodeWorldSyncEvent(event: string, payload: unknown): string {
  return `${WORLD_SYNC_EVENT_PREFIX}${JSON.stringify([event, payload])}`;
}

export async function installE2eWorldWebSocket(
  page: Page,
  worldMoves: WorldMoveIntent[],
  worldTeleports: WorldTeleportRequest[],
): Promise<void> {
  const spawnPos = worldSpawnPosition(getWorldMapLayout(DEFAULT_WORLD_MAP_ID));
  let remoteSeq = 1;

  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    ws.send(
      `0{"sid":"e2e-ws","upgrades":[],"pingInterval":${HANDSHAKE_PING_INTERVAL_MS},"pingTimeout":20000}`,
    );
    ws.onMessage((message) => {
      if (typeof message !== 'string') {
        return;
      }
      if (message === '2') {
        ws.send('3');
        return;
      }
      if (message.startsWith(`40${WORLD_SYNC_NS}`)) {
        ws.send(`40${WORLD_SYNC_NS},{"sid":"e2e-world-sync"}`);
        return;
      }
      if (message.startsWith('40')) {
        ws.send('40/ws/world,{"sid":"e2e-world"}');
        return;
      }
      if (!message.startsWith(WORLD_SYNC_EVENT_PREFIX)) {
        return;
      }

      const [eventName, payload] = JSON.parse(message.slice(WORLD_SYNC_EVENT_PREFIX.length)) as [
        string,
        unknown,
      ];

      if (eventName === WORLD_SYNC_SOCKET_EVENTS.JOIN) {
        const remotePeer: WorldAvatarState = {
          accountId: REMOTE_PEER_ID,
          username: 'Elena_Atlas',
          mapId: DEFAULT_WORLD_MAP_ID,
          seq: remoteSeq,
          position: { x: spawnPos.x + 2, y: spawnPos.y, z: spawnPos.z + 2 },
          yawRad: 0,
          locomotion: 'idle',
          serverTimeMs: Date.now(),
        };
        ws.send(
          encodeWorldSyncEvent(WORLD_SYNC_SOCKET_EVENTS.SPAWN, {
            mapId: DEFAULT_WORLD_MAP_ID,
            position: spawnPos,
            restored: false,
          }),
        );
        ws.send(
          encodeWorldSyncEvent(WORLD_SYNC_SOCKET_EVENTS.SNAPSHOT, {
            mapId: DEFAULT_WORLD_MAP_ID,
            serverTimeMs: Date.now(),
            avatars: [remotePeer],
          }),
        );
        return;
      }

      if (eventName === WORLD_SYNC_SOCKET_EVENTS.PING) {
        const ping = payload as { clientSentMs: number };
        ws.send(
          encodeWorldSyncEvent(WORLD_SYNC_SOCKET_EVENTS.PONG, {
            clientSentMs: ping.clientSentMs,
            serverTimeMs: Date.now(),
          }),
        );
        return;
      }

      if (eventName === WORLD_SYNC_SOCKET_EVENTS.TELEPORT) {
        const request = payload as WorldTeleportRequest;
        worldTeleports.push(request);
        ws.send(
          encodeWorldSyncEvent(WORLD_SYNC_SOCKET_EVENTS.TELEPORTED, {
            mapId: request.mapId,
            seq: request.seq + 1,
            position: resolveTeleportLanding(getWorldMapLayout(request.mapId), request.target),
          }),
        );
        return;
      }

      if (eventName === WORLD_SYNC_SOCKET_EVENTS.MOVE) {
        const move = payload as WorldMoveIntent;
        worldMoves.push(move);
        remoteSeq += 1;
        const nextPeer: WorldAvatarState = {
          accountId: REMOTE_PEER_ID,
          username: 'Elena_Atlas',
          mapId: move.mapId,
          seq: remoteSeq,
          position: {
            x: spawnPos.x + 2 + remoteSeq * 0.05,
            y: spawnPos.y,
            z: spawnPos.z + 2,
          },
          yawRad: 0.4,
          locomotion: 'walk',
          serverTimeMs: Date.now(),
        };
        ws.send(encodeWorldSyncEvent(WORLD_SYNC_SOCKET_EVENTS.AVATAR_STATE, nextPeer));
      }
    });
  });
}
