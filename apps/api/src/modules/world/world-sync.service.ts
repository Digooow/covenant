import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type WorldAvatarLeft,
  type WorldAvatarState,
  type WorldMapId,
  type WorldMoveIntent,
  type WorldPresenceSnapshot,
  type WorldSpawn,
  type WorldTeleportRequest,
  type WorldVector3,
  canTeleportInWorld,
  formatUnknownError,
  getWorldMapLayout,
  resolveAuthoritativeMove,
  resolveSpawnPosition,
  sampleSurfaceGround,
} from '@covenant/shared';
import type { ApiEnvConfig } from '../../config/env.schema';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { avatarStateOf, planTeleportAnchor } from './world-avatar-state';
import {
  claimLastPositionSaveSlot,
  claimPresencePersistSlot,
  createWorldSyncConnection,
  hasAnotherConnectionOnMap,
  isWorldConnectionRateLimited,
  leaveWorldPresence,
  persistWorldPresence,
} from './world-sync-connection.util';
import { WorldLastPositionStore } from './world-last-position.store';
import { WorldPresenceStore } from './world-presence.store';
import type { WorldSocketAccount } from './world-socket-session.resolver';
import type {
  WorldMoveOutcome,
  WorldSyncConnection,
  WorldTeleportOutcome,
} from './world-sync.types';

export type {
  WorldMoveOutcome,
  WorldTeleportOutcome,
} from './world-sync.types';

@Injectable()
export class WorldSyncService {
  private readonly connections = new Map<string, WorldSyncConnection>();
  private readonly multiReplicaEnabled: boolean;

  constructor(
    private readonly presence: WorldPresenceStore,
    private readonly lastPositions: WorldLastPositionStore,
    private readonly logger: StructuredLoggerService,
    config: ConfigService<ApiEnvConfig, true>,
  ) {
    this.multiReplicaEnabled = config.get('WS_REDIS_ADAPTER', { infer: true });
  }

  async join(
    connectionId: string,
    account: WorldSocketAccount,
    mapId: WorldMapId,
    nowMs: number,
  ): Promise<{
    readonly snapshot: WorldPresenceSnapshot;
    readonly left: WorldAvatarLeft | null;
    readonly spawn: WorldSpawn;
    readonly initialState: WorldAvatarState;
  }> {
    const left = await this.leave(connectionId);
    const layout = getWorldMapLayout(mapId);
    const lastKnown = await this.safeLastPosition(mapId, account.accountId);
    const { position, restored } = resolveSpawnPosition(
      layout,
      lastKnown,
      account.accountId,
      sampleSurfaceGround,
    );
    const initialState: WorldAvatarState = {
      accountId: account.accountId,
      username: account.username,
      mapId,
      seq: 0,
      position,
      yawRad: 0,
      locomotion: 'idle',
      serverTimeMs: nowMs,
    };
    this.connections.set(
      connectionId,
      createWorldSyncConnection({ account, mapId, layout, position, nowMs }),
    );
    await this.persistPresence(connectionId, initialState, nowMs);

    const avatars = await this.safeSnapshot(mapId, nowMs);
    return {
      left,
      spawn: { mapId, position, restored },
      initialState,
      snapshot: {
        mapId,
        serverTimeMs: nowMs,
        avatars: avatars.filter(
          (avatar) => avatar.accountId !== account.accountId,
        ),
      },
    };
  }

  async move(
    connectionId: string,
    intent: WorldMoveIntent,
    nowMs: number,
  ): Promise<WorldMoveOutcome> {
    const connection = this.connections.get(connectionId);
    if (connection?.mapId !== intent.mapId) {
      return { kind: 'ignored' };
    }
    if (isWorldConnectionRateLimited(connection, nowMs)) {
      return { kind: 'ignored' };
    }

    const verdict = resolveAuthoritativeMove(
      connection.anchor,
      intent,
      nowMs,
      connection.layout,
    );
    if (verdict.kind === 'stale') {
      return { kind: 'ignored' };
    }

    connection.anchor = {
      seq: intent.seq,
      position: verdict.position,
      serverTimeMs: nowMs,
    };
    const state = avatarStateOf(
      connection.account,
      { ...intent, position: verdict.position },
      nowMs,
    );
    await this.persistCoalesced(connectionId, connection, state, nowMs);
    await this.saveLastPositionCoalesced(connection, nowMs);

    return {
      kind: 'broadcast',
      state,
      correction:
        verdict.kind === 'corrected'
          ? { seq: intent.seq, position: verdict.position }
          : null,
    };
  }

  async teleport(
    connectionId: string,
    request: WorldTeleportRequest,
    nowMs: number,
  ): Promise<WorldTeleportOutcome> {
    const connection = this.connections.get(connectionId);
    if (connection?.mapId !== request.mapId) {
      return { kind: 'ignored' };
    }
    if (!canTeleportInWorld(connection.account.role)) {
      return { kind: 'ignored' };
    }
    if (isWorldConnectionRateLimited(connection, nowMs)) {
      return { kind: 'ignored' };
    }

    connection.anchor = planTeleportAnchor(
      connection.anchor,
      connection.layout,
      request,
      nowMs,
    );
    const { seq, position } = connection.anchor;
    const state = avatarStateOf(
      connection.account,
      { mapId: request.mapId, seq, position, yawRad: 0, locomotion: 'idle' },
      nowMs,
    );
    connection.lastPersistMs = nowMs;
    connection.lastPositionSavedMs = nowMs;
    await this.persistPresence(connectionId, state, nowMs);
    await this.saveLastPosition(connection, position);
    return {
      kind: 'teleported',
      state,
      arrival: { mapId: request.mapId, seq, position },
    };
  }

  async leave(
    connectionId: string,
    nowMs = Date.now(),
  ): Promise<WorldAvatarLeft | null> {
    const connection = this.connections.get(connectionId);
    if (!connection) {
      return null;
    }
    this.connections.delete(connectionId);
    const { account, mapId } = connection;
    await this.saveLastPosition(connection, connection.anchor.position);
    const hasLocalOther = hasAnotherConnectionOnMap(
      this.connections.values(),
      account.accountId,
      mapId,
    );
    return leaveWorldPresence({
      presence: this.presence,
      multiReplicaEnabled: this.multiReplicaEnabled,
      connectionId,
      accountId: account.accountId,
      mapId,
      nowMs,
      hasLocalOther,
      onError: (operation, error) => this.logPresenceFailure(operation, error),
    });
  }

  private persistPresence(
    connectionId: string,
    state: WorldAvatarState,
    nowMs: number,
  ): Promise<void> {
    return persistWorldPresence({
      presence: this.presence,
      multiReplicaEnabled: this.multiReplicaEnabled,
      connectionId,
      state,
      nowMs,
      onError: (operation, error) => this.logPresenceFailure(operation, error),
    });
  }

  private async persistCoalesced(
    connectionId: string,
    connection: WorldSyncConnection,
    state: WorldAvatarState,
    nowMs: number,
  ): Promise<void> {
    if (!claimPresencePersistSlot(connection, nowMs)) {
      return;
    }
    await this.persistPresence(connectionId, state, nowMs);
  }

  private async saveLastPositionCoalesced(
    connection: WorldSyncConnection,
    nowMs: number,
  ): Promise<void> {
    if (!claimLastPositionSaveSlot(connection, nowMs)) {
      return;
    }
    await this.saveLastPosition(connection, connection.anchor.position);
  }

  private async saveLastPosition(
    connection: WorldSyncConnection,
    position: WorldVector3,
  ): Promise<void> {
    await this.lastPositions
      .save(connection.mapId, connection.account.accountId, position)
      .catch((error: unknown) =>
        this.logPresenceFailure('last-position save', error),
      );
  }

  private async safeLastPosition(
    mapId: WorldMapId,
    accountId: string,
  ): Promise<WorldVector3 | null> {
    try {
      return await this.lastPositions.read(mapId, accountId);
    } catch (error) {
      this.logPresenceFailure('last-position read', error);
      return null;
    }
  }

  private async safeSnapshot(
    mapId: WorldMapId,
    nowMs: number,
  ): Promise<WorldAvatarState[]> {
    try {
      return await this.presence.snapshot(mapId, nowMs);
    } catch (error) {
      this.logPresenceFailure('snapshot', error);
      return [];
    }
  }

  private logPresenceFailure(operation: string, error: unknown): void {
    this.logger.emitEvent(
      'warn',
      `World presence ${operation} failed: ${formatUnknownError(error)}`,
      {
        context: WorldSyncService.name,
        errorCode: 'WORLD_PRESENCE_REDIS_ERROR',
      },
    );
  }
}
