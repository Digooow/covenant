import {
  WORLD_SYNC_LIMITS,
  type WorldAvatarLeft,
  type WorldAvatarState,
  type WorldMapId,
  type WorldMapLayout,
  type WorldVector3,
} from '@covenant/shared';
import type { WorldPresenceStore } from './world-presence.store';
import type { WorldSocketAccount } from './world-socket-session.resolver';
import type { WorldSyncConnection } from './world-sync.types';

export const WORLD_RATE_WINDOW_MS = 1_000;

export function createWorldSyncConnection(params: {
  readonly account: WorldSocketAccount;
  readonly mapId: WorldMapId;
  readonly layout: WorldMapLayout;
  readonly position: WorldVector3;
  readonly nowMs: number;
}): WorldSyncConnection {
  return {
    account: params.account,
    mapId: params.mapId,
    layout: params.layout,
    anchor: { seq: 0, position: params.position, serverTimeMs: params.nowMs },
    lastPersistMs: params.nowMs,
    lastPositionSavedMs: params.nowMs,
    rateWindowStartMs: params.nowMs,
    movesInWindow: 0,
  };
}

export function isWorldConnectionRateLimited(
  connection: WorldSyncConnection,
  nowMs: number,
): boolean {
  if (nowMs - connection.rateWindowStartMs >= WORLD_RATE_WINDOW_MS) {
    connection.rateWindowStartMs = nowMs;
    connection.movesInWindow = 0;
  }
  connection.movesInWindow += 1;
  return connection.movesInWindow > WORLD_SYNC_LIMITS.MAX_MOVES_PER_SECOND;
}

export function claimPresencePersistSlot(
  connection: WorldSyncConnection,
  nowMs: number,
): boolean {
  const elapsed = nowMs - connection.lastPersistMs;
  if (elapsed < WORLD_SYNC_LIMITS.PRESENCE_PERSIST_INTERVAL_MS) {
    return false;
  }
  connection.lastPersistMs = nowMs;
  return true;
}

export function claimLastPositionSaveSlot(
  connection: WorldSyncConnection,
  nowMs: number,
): boolean {
  const elapsed = nowMs - connection.lastPositionSavedMs;
  if (elapsed < WORLD_SYNC_LIMITS.LAST_POSITION_PERSIST_INTERVAL_MS) {
    return false;
  }
  connection.lastPositionSavedMs = nowMs;
  return true;
}

export function hasAnotherConnectionOnMap(
  connections: Iterable<WorldSyncConnection>,
  accountId: string,
  mapId: WorldMapId,
): boolean {
  for (const other of connections) {
    if (other.account.accountId === accountId && other.mapId === mapId) {
      return true;
    }
  }
  return false;
}

export async function persistWorldPresence(params: {
  readonly presence: WorldPresenceStore;
  readonly multiReplicaEnabled: boolean;
  readonly connectionId: string;
  readonly state: WorldAvatarState;
  readonly nowMs: number;
  readonly onError: (operation: string, error: unknown) => void;
}): Promise<void> {
  const writes: Promise<void>[] = [
    params.presence
      .upsert(params.state, params.nowMs)
      .catch((error: unknown) => params.onError('upsert', error)),
  ];
  if (params.multiReplicaEnabled) {
    writes.push(
      params.presence
        .registerConnection(
          params.state.mapId,
          params.state.accountId,
          params.connectionId,
          params.nowMs,
        )
        .catch((error: unknown) => params.onError('register-conn', error)),
    );
  }
  await Promise.all(writes);
}

export async function leaveWorldPresence(params: {
  readonly presence: WorldPresenceStore;
  readonly multiReplicaEnabled: boolean;
  readonly connectionId: string;
  readonly accountId: string;
  readonly mapId: WorldMapId;
  readonly nowMs: number;
  readonly hasLocalOther: boolean;
  readonly onError: (operation: string, error: unknown) => void;
}): Promise<WorldAvatarLeft | null> {
  if (!params.multiReplicaEnabled) {
    if (params.hasLocalOther) {
      return null;
    }
    await params.presence
      .remove(params.mapId, params.accountId)
      .catch((error: unknown) => params.onError('remove', error));
    return { accountId: params.accountId, mapId: params.mapId };
  }
  let removedLastInRedis = true;
  try {
    removedLastInRedis =
      await params.presence.unregisterConnectionAndRemoveIfLast(
        params.mapId,
        params.accountId,
        params.connectionId,
        params.nowMs,
      );
  } catch (error) {
    params.onError('leave-conn', error);
  }
  return params.hasLocalOther || !removedLastInRedis
    ? null
    : { accountId: params.accountId, mapId: params.mapId };
}
