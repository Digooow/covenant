import type {
  CharacterAppearance,
  WorldAppearanceUpdate,
  WorldAvatarAppearance,
  WorldAvatarState,
  WorldMapId,
  WorldVector3,
} from '@covenant/shared';
import type { CharacterRepository } from '../characters/character.repository';
import { avatarStateOf, parseSafeAppearance } from './world-avatar-state';
import type { WorldLastPositionStore } from './world-last-position.store';
import type { WorldPresenceStore } from './world-presence.store';
import {
  claimAppearanceSyncSlot,
  isWorldConnectionRateLimited,
} from './world-sync-connection.util';
import type { WorldSyncConnection } from './world-sync.types';

export type WorldSyncErrorLogger = (operation: string, error: unknown) => void;

export async function safeResolveAppearance(
  characters: CharacterRepository,
  accountId: string,
  characterId: string | undefined,
  onError: WorldSyncErrorLogger,
): Promise<CharacterAppearance | undefined> {
  try {
    const raw = await characters.findAppearanceForAccount(
      accountId,
      characterId,
    );
    return parseSafeAppearance(raw);
  } catch (error) {
    onError('appearance read', error);
    return undefined;
  }
}

export async function applyWorldAppearanceUpdate(params: {
  readonly connections: ReadonlyMap<string, WorldSyncConnection>;
  readonly characters: CharacterRepository;
  readonly connectionId: string;
  readonly request: WorldAppearanceUpdate;
  readonly nowMs: number;
  readonly persistPresence: (
    connectionId: string,
    state: WorldAvatarState,
    nowMs: number,
  ) => Promise<void>;
  readonly onError: WorldSyncErrorLogger;
}): Promise<WorldAvatarAppearance | null> {
  const connection = params.connections.get(params.connectionId);
  if (connection?.mapId !== params.request.mapId) {
    return null;
  }
  if (
    isWorldConnectionRateLimited(connection, params.nowMs) ||
    !claimAppearanceSyncSlot(connection, params.nowMs)
  ) {
    return null;
  }
  connection.appearanceVersion += 1;
  const requestVersion = connection.appearanceVersion;
  const appearance = await safeResolveAppearance(
    params.characters,
    connection.account.accountId,
    params.request.characterId,
    params.onError,
  );
  if (
    !appearance ||
    params.connections.get(params.connectionId) !== connection ||
    connection.appearanceVersion !== requestVersion
  ) {
    return null;
  }
  connection.appearance = appearance;
  const state = avatarStateOf(
    connection.account,
    {
      mapId: connection.mapId,
      seq: connection.anchor.seq,
      position: connection.anchor.position,
      yawRad: connection.lastYawRad,
      locomotion: connection.lastLocomotion,
    },
    params.nowMs,
    appearance,
  );
  connection.lastPersistMs = params.nowMs;
  await params.persistPresence(params.connectionId, state, params.nowMs);
  return {
    accountId: connection.account.accountId,
    mapId: connection.mapId,
    appearance,
  };
}

export async function readSafeLastPosition(
  lastPositions: WorldLastPositionStore,
  mapId: WorldMapId,
  accountId: string,
  onError: WorldSyncErrorLogger,
): Promise<WorldVector3 | null> {
  try {
    return await lastPositions.read(mapId, accountId);
  } catch (error) {
    onError('last-position read', error);
    return null;
  }
}

export async function readSafePresenceSnapshot(
  presence: WorldPresenceStore,
  mapId: WorldMapId,
  nowMs: number,
  onError: WorldSyncErrorLogger,
): Promise<WorldAvatarState[]> {
  try {
    return await presence.snapshot(mapId, nowMs);
  } catch (error) {
    onError('snapshot', error);
    return [];
  }
}

export async function readWorldJoinInputs(params: {
  readonly lastPositions: WorldLastPositionStore;
  readonly characters: CharacterRepository;
  readonly mapId: WorldMapId;
  readonly accountId: string;
  readonly characterId?: string;
  readonly onError: WorldSyncErrorLogger;
}): Promise<{
  readonly lastKnown: WorldVector3 | null;
  readonly appearance: CharacterAppearance | undefined;
}> {
  const [lastKnown, appearance] = await Promise.all([
    readSafeLastPosition(
      params.lastPositions,
      params.mapId,
      params.accountId,
      params.onError,
    ),
    safeResolveAppearance(
      params.characters,
      params.accountId,
      params.characterId,
      params.onError,
    ),
  ]);
  return { lastKnown, appearance };
}
