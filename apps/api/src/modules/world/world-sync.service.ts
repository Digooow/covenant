import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type WorldAppearanceUpdate,
  type WorldAvatarAppearance,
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
import { CharacterRepository } from '../characters/character.repository';
import { avatarStateOf, planTeleportAnchor } from './world-avatar-state';
import {
  applyWorldAppearanceUpdate,
  readSafePresenceSnapshot,
  readWorldJoinInputs,
} from './world-sync-appearance.util';
import {
  connectionPositionOf,
  createWorldSyncConnection,
  flushMovePersistence,
  hasAnotherConnectionOnMap,
  isWorldConnectionRateLimited,
  leaveWorldPresence,
  markTeleportedConnection,
  persistWorldPresence,
  saveLastPositionSafe,
} from './world-sync-connection.util';
import { WorldLastPositionStore } from './world-last-position.store';
import { WorldPresenceStore } from './world-presence.store';
import type { WorldSocketAccount } from './world-socket-session.resolver';
import type {
  WorldConnectionPosition,
  WorldMoveOutcome,
  WorldSyncConnection,
  WorldTeleportOutcome,
} from './world-sync.types';

export type {
  WorldConnectionPosition,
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
    private readonly characters: CharacterRepository,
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
    characterId?: string,
  ): Promise<{
    readonly snapshot: WorldPresenceSnapshot;
    readonly left: WorldAvatarLeft | null;
    readonly spawn: WorldSpawn;
    readonly initialState: WorldAvatarState;
  }> {
    const left = await this.leave(connectionId);
    const layout = getWorldMapLayout(mapId);
    const { lastKnown, appearance } = await readWorldJoinInputs({
      lastPositions: this.lastPositions,
      characters: this.characters,
      mapId,
      accountId: account.accountId,
      characterId,
      onError: this.onPresenceError,
    });
    const { position, restored } = resolveSpawnPosition(
      layout,
      lastKnown,
      account.accountId,
      sampleSurfaceGround,
    );
    const initialState = avatarStateOf(
      account,
      { mapId, seq: 0, position, yawRad: 0, locomotion: 'idle' },
      nowMs,
      appearance,
    );
    this.connections.set(
      connectionId,
      createWorldSyncConnection({
        account,
        mapId,
        layout,
        position,
        appearance,
        nowMs,
      }),
    );
    await this.persistPresence(connectionId, initialState, nowMs);

    const avatars = await readSafePresenceSnapshot(
      this.presence,
      mapId,
      nowMs,
      this.onPresenceError,
    );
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
    if (connection?.mapId !== intent.mapId) return { kind: 'ignored' };
    if (isWorldConnectionRateLimited(connection, nowMs))
      return { kind: 'ignored' };

    const { anchor, layout } = connection;
    const raw = resolveAuthoritativeMove(anchor, intent, nowMs, layout);
    if (raw.kind === 'stale') return { kind: 'ignored' };
    const { x, z } = raw.position;
    const clamped = { seq: intent.seq, position: raw.position };
    const col = resolveAuthoritativeMove(anchor, clamped, nowMs, layout, {
      groundHeightM: sampleSurfaceGround(layout, x, z),
      freeFlight: false,
    });
    if (col.kind === 'stale') return { kind: 'ignored' };
    const verdict = col.kind === 'accepted' ? raw : col;

    connection.anchor = {
      seq: intent.seq,
      position: verdict.position,
      serverTimeMs: nowMs,
    };
    connection.lastYawRad = intent.yawRad;
    connection.lastLocomotion = intent.locomotion;
    const state = avatarStateOf(
      connection.account,
      { ...intent, position: verdict.position },
      nowMs,
      connection.appearance,
    );
    await flushMovePersistence({
      presence: this.presence,
      multiReplicaEnabled: this.multiReplicaEnabled,
      save: this.persistLastPosition,
      connectionId,
      connection,
      state,
      nowMs,
      onError: this.onPresenceError,
    });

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
    if (connection?.mapId !== request.mapId) return { kind: 'ignored' };
    if (!canTeleportInWorld(connection.account.role))
      return { kind: 'ignored' };
    if (isWorldConnectionRateLimited(connection, nowMs))
      return { kind: 'ignored' };

    connection.anchor = planTeleportAnchor(
      connection.anchor,
      connection.layout,
      request,
      nowMs,
    );
    const { seq, position } = connection.anchor;
    markTeleportedConnection(connection, nowMs);
    const state = avatarStateOf(
      connection.account,
      { mapId: request.mapId, seq, position, yawRad: 0, locomotion: 'idle' },
      nowMs,
      connection.appearance,
    );
    await this.persistPresence(connectionId, state, nowMs);
    await saveLastPositionSafe({
      save: this.persistLastPosition,
      connection,
      position,
      onError: this.onPresenceError,
    });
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
    if (!connection) return null;
    this.connections.delete(connectionId);
    const { account, mapId } = connection;
    await saveLastPositionSafe({
      save: this.persistLastPosition,
      connection,
      position: connection.anchor.position,
      onError: this.onPresenceError,
    });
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
      onError: this.onPresenceError,
    });
  }

  /** Posição autoritativa da conexão, para checagens de alcance (criação, coleta). */
  positionOf(connectionId: string): WorldConnectionPosition | null {
    return connectionPositionOf(this.connections.get(connectionId));
  }

  updateAppearance(
    connectionId: string,
    request: WorldAppearanceUpdate,
    nowMs: number,
  ): Promise<WorldAvatarAppearance | null> {
    return applyWorldAppearanceUpdate({
      connections: this.connections,
      characters: this.characters,
      connectionId,
      request,
      nowMs,
      persistPresence: (id, state, ts) => this.persistPresence(id, state, ts),
      onError: this.onPresenceError,
    });
  }

  private readonly onPresenceError = (operation: string, error: unknown) =>
    this.logger.emitEvent(
      'warn',
      `World presence ${operation} failed: ${formatUnknownError(error)}`,
      {
        context: WorldSyncService.name,
        errorCode: 'WORLD_PRESENCE_REDIS_ERROR',
      },
    );
  private readonly persistLastPosition = (
    mapId: WorldMapId,
    accountId: string,
    position: WorldVector3,
  ) => this.lastPositions.save(mapId, accountId, position);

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
      onError: this.onPresenceError,
    });
  }
}
