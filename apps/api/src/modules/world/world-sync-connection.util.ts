import {
  type CharacterAppearance,
  WORLD_SYNC_LIMITS,
  type WorldAvatarLeft,
  type WorldAvatarState,
  type WorldMapId,
  type WorldMapLayout,
  type WorldVector3,
} from '@covenant/shared';
import type { WorldPresenceStore } from './world-presence.store';
import type { WorldSocketAccount } from './world-socket-session.resolver';
import type {
  WorldConnectionPosition,
  WorldSyncConnection,
} from './world-sync.types';

export const WORLD_RATE_WINDOW_MS = 1_000;
export const APPEARANCE_SYNC_COOLDOWN_MS = 1_500;

export function createWorldSyncConnection(params: {
  readonly account: WorldSocketAccount;
  readonly mapId: WorldMapId;
  readonly layout: WorldMapLayout;
  readonly position: WorldVector3;
  readonly appearance?: CharacterAppearance;
  readonly nowMs: number;
}): WorldSyncConnection {
  return {
    account: params.account,
    mapId: params.mapId,
    layout: params.layout,
    anchor: { seq: 0, position: params.position, serverTimeMs: params.nowMs },
    lastYawRad: 0,
    lastLocomotion: 'idle',
    appearance: params.appearance,
    appearanceVersion: 0,
    lastAppearanceSyncMs: params.nowMs - APPEARANCE_SYNC_COOLDOWN_MS,
    lastPersistMs: params.nowMs,
    lastPositionSavedMs: params.nowMs,
    rateWindowStartMs: params.nowMs,
    movesInWindow: 0,
  };
}

export function claimAppearanceSyncSlot(
  connection: WorldSyncConnection,
  nowMs: number,
): boolean {
  if (nowMs - connection.lastAppearanceSyncMs < APPEARANCE_SYNC_COOLDOWN_MS) {
    return false;
  }
  connection.lastAppearanceSyncMs = nowMs;
  return true;
}

export class WorldConnectionSlotTracker {
  private readonly connectionsByIp = new Map<string, number>();
  private readonly socketIpMap = new Map<string, string>();
  private totalConnections = 0;

  constructor(
    private readonly maxTotal: number,
    private readonly maxPerIp: number,
  ) {}

  reserve(clientId: string, ip: string): boolean {
    if (this.socketIpMap.has(clientId)) {
      return true;
    }
    const ipCount = this.connectionsByIp.get(ip) ?? 0;
    if (this.totalConnections >= this.maxTotal || ipCount >= this.maxPerIp) {
      return false;
    }
    this.socketIpMap.set(clientId, ip);
    this.connectionsByIp.set(ip, ipCount + 1);
    this.totalConnections += 1;
    return true;
  }

  release(clientId: string): void {
    const ip = this.socketIpMap.get(clientId);
    if (!ip) {
      return;
    }
    this.socketIpMap.delete(clientId);
    this.totalConnections = Math.max(0, this.totalConnections - 1);
    const next = (this.connectionsByIp.get(ip) ?? 0) - 1;
    if (next <= 0) {
      this.connectionsByIp.delete(ip);
      return;
    }
    this.connectionsByIp.set(ip, next);
  }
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

async function persistWorldPresenceCoalesced(params: {
  readonly presence: WorldPresenceStore;
  readonly multiReplicaEnabled: boolean;
  readonly connectionId: string;
  readonly connection: WorldSyncConnection;
  readonly state: WorldAvatarState;
  readonly nowMs: number;
  readonly onError: (operation: string, error: unknown) => void;
}): Promise<void> {
  if (!claimPresencePersistSlot(params.connection, params.nowMs)) {
    return;
  }
  await persistWorldPresence(params);
}

export async function saveLastPositionSafe(params: {
  readonly save: (
    mapId: WorldMapId,
    accountId: string,
    position: WorldVector3,
  ) => Promise<void>;
  readonly connection: WorldSyncConnection;
  readonly position: WorldVector3;
  readonly onError: (operation: string, error: unknown) => void;
}): Promise<void> {
  await params
    .save(
      params.connection.mapId,
      params.connection.account.accountId,
      params.position,
    )
    .catch((error: unknown) => params.onError('last-position save', error));
}

async function saveLastPositionCoalesced(params: {
  readonly save: (
    mapId: WorldMapId,
    accountId: string,
    position: WorldVector3,
  ) => Promise<void>;
  readonly connection: WorldSyncConnection;
  readonly nowMs: number;
  readonly onError: (operation: string, error: unknown) => void;
}): Promise<void> {
  if (!claimLastPositionSaveSlot(params.connection, params.nowMs)) {
    return;
  }
  await saveLastPositionSafe({
    ...params,
    position: params.connection.anchor.position,
  });
}

export async function flushMovePersistence(params: {
  readonly presence: WorldPresenceStore;
  readonly multiReplicaEnabled: boolean;
  readonly save: (
    mapId: WorldMapId,
    accountId: string,
    position: WorldVector3,
  ) => Promise<void>;
  readonly connectionId: string;
  readonly connection: WorldSyncConnection;
  readonly state: WorldAvatarState;
  readonly nowMs: number;
  readonly onError: (operation: string, error: unknown) => void;
}): Promise<void> {
  await persistWorldPresenceCoalesced(params);
  await saveLastPositionCoalesced(params);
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

export function connectionPositionOf(
  connection: WorldSyncConnection | undefined,
): WorldConnectionPosition | null {
  if (!connection) return null;
  return {
    accountId: connection.account.accountId,
    mapId: connection.mapId,
    layout: connection.layout,
    position: { ...connection.anchor.position },
  };
}

/** Teleporte para parado e já grava presença e última posição no mesmo instante. */
export function markTeleportedConnection(
  connection: WorldSyncConnection,
  nowMs: number,
): void {
  connection.lastYawRad = 0;
  connection.lastLocomotion = 'idle';
  connection.lastPersistMs = nowMs;
  connection.lastPositionSavedMs = nowMs;
}
