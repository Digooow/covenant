import { Injectable } from '@nestjs/common';
import {
  type AuthoritativeAnchor,
  WORLD_SYNC_LIMITS,
  type WorldAvatarLeft,
  type WorldAvatarState,
  type WorldMapId,
  type WorldMoveCorrection,
  type WorldMoveIntent,
  type WorldPresenceSnapshot,
  resolveAuthoritativeMove,
} from '@covenant/shared';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { WorldPresenceEventsPublisher } from './world-presence-events.publisher';
import { WorldPresenceStore } from './world-presence.store';
import type { WorldSocketAccount } from './world-socket-session.resolver';

const RATE_WINDOW_MS = 1_000;

interface WorldSyncConnection {
  readonly account: WorldSocketAccount;
  readonly mapId: WorldMapId;
  anchor: AuthoritativeAnchor | null;
  lastPersistMs: number;
  rateWindowStartMs: number;
  movesInWindow: number;
}

export type WorldMoveOutcome =
  | { readonly kind: 'ignored' }
  | {
      readonly kind: 'broadcast';
      readonly state: WorldAvatarState;
      readonly correction: WorldMoveCorrection | null;
    };

/**
 * Orquestra a sincronização autoritativa: valida passos de movimento,
 * mantém a âncora por conexão e persiste presença no Redis de forma coalescida.
 */
@Injectable()
export class WorldSyncService {
  private readonly connections = new Map<string, WorldSyncConnection>();

  constructor(
    private readonly presence: WorldPresenceStore,
    private readonly presenceEvents: WorldPresenceEventsPublisher,
    private readonly logger: StructuredLoggerService,
  ) {}

  async join(
    connectionId: string,
    account: WorldSocketAccount,
    mapId: WorldMapId,
    nowMs: number,
  ): Promise<{
    readonly snapshot: WorldPresenceSnapshot;
    readonly left: WorldAvatarLeft | null;
  }> {
    const left = await this.leave(connectionId);
    this.connections.set(connectionId, {
      account,
      mapId,
      anchor: null,
      lastPersistMs: 0,
      rateWindowStartMs: nowMs,
      movesInWindow: 0,
    });
    void this.presenceEvents.publish('world.presence.joined', account, mapId);

    const avatars = await this.safeSnapshot(mapId, nowMs);
    return {
      left,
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
    if (this.isRateLimited(connection, nowMs)) {
      return { kind: 'ignored' };
    }

    const verdict = resolveAuthoritativeMove(connection.anchor, intent, nowMs);
    if (verdict.kind === 'stale') {
      return { kind: 'ignored' };
    }

    connection.anchor = {
      seq: intent.seq,
      position: verdict.position,
      serverTimeMs: nowMs,
    };
    const state: WorldAvatarState = {
      accountId: connection.account.accountId,
      username: connection.account.username,
      mapId: intent.mapId,
      seq: intent.seq,
      position: verdict.position,
      yawRad: intent.yawRad,
      locomotion: intent.locomotion,
      serverTimeMs: nowMs,
    };
    await this.persistCoalesced(connection, state, nowMs);

    return {
      kind: 'broadcast',
      state,
      correction:
        verdict.kind === 'corrected'
          ? { seq: intent.seq, position: verdict.position }
          : null,
    };
  }

  async leave(connectionId: string): Promise<WorldAvatarLeft | null> {
    const connection = this.connections.get(connectionId);
    if (!connection) {
      return null;
    }
    this.connections.delete(connectionId);
    const { account, mapId } = connection;
    await this.presence
      .remove(mapId, account.accountId)
      .catch((error: unknown) => this.logPresenceFailure('remove', error));
    void this.presenceEvents.publish('world.presence.left', account, mapId);
    return { accountId: account.accountId, mapId };
  }

  private isRateLimited(
    connection: WorldSyncConnection,
    nowMs: number,
  ): boolean {
    if (nowMs - connection.rateWindowStartMs >= RATE_WINDOW_MS) {
      connection.rateWindowStartMs = nowMs;
      connection.movesInWindow = 0;
    }
    connection.movesInWindow += 1;
    return connection.movesInWindow > WORLD_SYNC_LIMITS.MAX_MOVES_PER_SECOND;
  }

  private async persistCoalesced(
    connection: WorldSyncConnection,
    state: WorldAvatarState,
    nowMs: number,
  ): Promise<void> {
    const elapsed = nowMs - connection.lastPersistMs;
    if (elapsed < WORLD_SYNC_LIMITS.PRESENCE_PERSIST_INTERVAL_MS) {
      return;
    }
    connection.lastPersistMs = nowMs;
    await this.presence
      .upsert(state, nowMs)
      .catch((error: unknown) => this.logPresenceFailure('upsert', error));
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
      `World presence ${operation} failed: ${String(error)}`,
      {
        context: WorldSyncService.name,
        errorCode: 'WORLD_PRESENCE_REDIS_ERROR',
      },
    );
  }
}
