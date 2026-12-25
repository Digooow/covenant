import { Inject, type OnModuleDestroy } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  WORLD_SYNC_ERROR_CODES,
  WORLD_SYNC_SOCKET_EVENTS,
  WorldAppearanceUpdateSchema,
  type WorldAvatarLeft,
  WorldJoinRequestSchema,
  type WorldMapId,
  WorldMoveIntentSchema,
  WorldPingSchema,
  WorldTeleportRequestSchema,
  type WorldSyncErrorCode,
} from '@covenant/shared';
import type { DefaultEventsMap, Server, Socket } from 'socket.io';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import {
  WEBSOCKET_EDGE_POLICY,
  type WebSocketEdgePolicy,
  isAllowedWebSocketOrigin,
  resolveSocketClientIp,
} from './websocket-edge-policy';
import { SessionRevocationNotifier } from '../auth/session-revocation.notifier';
import {
  type WorldSocketIdentity,
  WorldSocketSessionResolver,
} from './world-socket-session.resolver';
import {
  buildAccountRoom,
  buildFamilyRoom,
  dropRevokedWorldSockets,
} from './world-sync-revocation.util';
import { WorldConnectionSlotTracker } from './world-sync-connection.util';
import {
  createWorldSyncHandshakeMiddleware,
  logWorldSyncHandlerFailure,
  logWorldSyncHandshakeFailure,
  runGuardedWorldEvent,
} from './world-sync-handshake.util';
import {
  SerializedTaskQueue,
  WorldJoinRateLimiter,
} from './world-sync-join.util';
import { WorldSyncService } from './world-sync.service';

const MAX_SYNC_PER_IP = 10;
const MAX_SYNC_TOTAL = 1000;

interface WorldSyncSocketData {
  account?: WorldSocketIdentity;
  mapId?: WorldMapId;
}

export type WorldSyncSocket = Socket<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  WorldSyncSocketData
>;

export function buildMapRoom(mapId: WorldMapId): string {
  return `map:${mapId}`;
}

@WebSocketGateway({
  namespace: '/ws/world-sync',
})
export class WorldSyncGateway
  implements
    OnGatewayInit,
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnModuleDestroy
{
  @WebSocketServer()
  server?: Server;

  private readonly slots = new WorldConnectionSlotTracker(
    MAX_SYNC_TOTAL,
    MAX_SYNC_PER_IP,
  );
  private readonly joinQueue = new SerializedTaskQueue();
  private readonly joinLimiter = new WorldJoinRateLimiter();
  private unsubscribeRevocations?: () => void;

  constructor(
    private readonly sessionResolver: WorldSocketSessionResolver,
    private readonly worldSync: WorldSyncService,
    private readonly revocations: SessionRevocationNotifier,
    private readonly logger: StructuredLoggerService,
    @Inject(WEBSOCKET_EDGE_POLICY)
    private readonly edgePolicy: WebSocketEdgePolicy,
  ) {}

  afterInit(server: Server): void {
    this.unsubscribeRevocations = this.revocations.subscribe((revocation) => {
      dropRevokedWorldSockets(this.server ?? server, revocation);
    });
    const handshake = createWorldSyncHandshakeMiddleware<WorldSyncSocket>({
      authenticate: (socket) => this.authenticateHandshake(socket),
      onInfraError: (error) => logWorldSyncHandshakeFailure(this.logger, error),
    });
    server.use((socket, next) => handshake(socket as WorldSyncSocket, next));
  }

  async handleConnection(client: WorldSyncSocket): Promise<void> {
    const ip = resolveSocketClientIp(client, this.edgePolicy.trustProxy);
    if (!this.slots.reserve(client.id, ip)) {
      this.rejectConnection(client, WORLD_SYNC_ERROR_CODES.CONNECTION_LIMIT);
      return;
    }
    try {
      const account =
        client.data.account ?? (await this.authenticateHandshake(client));
      if (!account) {
        this.rejectConnection(client, WORLD_SYNC_ERROR_CODES.UNAUTHENTICATED);
        return;
      }
      client.data.account = account;
      await client.join([
        buildAccountRoom(account.accountId),
        buildFamilyRoom(account.familyId),
      ]);
    } catch (error) {
      logWorldSyncHandshakeFailure(this.logger, error);
      this.rejectConnection(client, WORLD_SYNC_ERROR_CODES.SYNC_UNAVAILABLE);
    }
  }

  onModuleDestroy(): void {
    this.unsubscribeRevocations?.();
  }

  async handleDisconnect(client: WorldSyncSocket): Promise<void> {
    this.slots.release(client.id);
    this.joinLimiter.release(client.id);
    try {
      this.announceLeft(await this.worldSync.leave(client.id));
    } catch (error) {
      logWorldSyncHandlerFailure(this.logger, 'disconnect', error);
    }
  }

  /**
   * Dois `world:join` seguidos no mesmo socket rodam um depois do outro: em
   * paralelo, os dois entravam em salas de mapa e só um saía. Acima do
   * orçamento o join é ignorado, como move/teleport limitados.
   */
  @SubscribeMessage(WORLD_SYNC_SOCKET_EVENTS.JOIN)
  handleJoin(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    if (!this.joinLimiter.tryConsume(client.id, Date.now())) {
      return Promise.resolve();
    }
    return runGuardedWorldEvent(
      this.logger,
      client,
      WORLD_SYNC_SOCKET_EVENTS.JOIN,
      () => this.joinQueue.run(client.id, () => this.joinMap(client, body)),
    );
  }

  @SubscribeMessage(WORLD_SYNC_SOCKET_EVENTS.MOVE)
  handleMove(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const parsed = WorldMoveIntentSchema.safeParse(body);
    if (!parsed.success) return Promise.resolve();
    return runGuardedWorldEvent(
      this.logger,
      client,
      WORLD_SYNC_SOCKET_EVENTS.MOVE,
      async () => {
        const outcome = await this.worldSync.move(
          client.id,
          parsed.data,
          Date.now(),
        );
        if (outcome.kind === 'ignored') return;
        client
          .to(buildMapRoom(outcome.state.mapId))
          .emit(WORLD_SYNC_SOCKET_EVENTS.AVATAR_STATE, outcome.state);
        if (outcome.correction) {
          client.emit(
            WORLD_SYNC_SOCKET_EVENTS.MOVE_CORRECTED,
            outcome.correction,
          );
        }
      },
    );
  }

  @SubscribeMessage(WORLD_SYNC_SOCKET_EVENTS.TELEPORT)
  handleTeleport(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const parsed = WorldTeleportRequestSchema.safeParse(body);
    if (!parsed.success) return Promise.resolve();
    return runGuardedWorldEvent(
      this.logger,
      client,
      WORLD_SYNC_SOCKET_EVENTS.TELEPORT,
      async () => {
        const outcome = await this.worldSync.teleport(
          client.id,
          parsed.data,
          Date.now(),
        );
        if (outcome.kind === 'ignored') return;
        client
          .to(buildMapRoom(outcome.state.mapId))
          .emit(WORLD_SYNC_SOCKET_EVENTS.AVATAR_STATE, outcome.state);
        client.emit(WORLD_SYNC_SOCKET_EVENTS.TELEPORTED, outcome.arrival);
      },
    );
  }

  @SubscribeMessage(WORLD_SYNC_SOCKET_EVENTS.APPEARANCE_UPDATE)
  handleAppearance(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const parsed = WorldAppearanceUpdateSchema.safeParse(body);
    if (!parsed.success) return Promise.resolve();
    return runGuardedWorldEvent(
      this.logger,
      client,
      WORLD_SYNC_SOCKET_EVENTS.APPEARANCE_UPDATE,
      async () => {
        const update = await this.worldSync.updateAppearance(
          client.id,
          parsed.data,
          Date.now(),
        );
        if (!update) return;
        client
          .to(buildMapRoom(update.mapId))
          .emit(WORLD_SYNC_SOCKET_EVENTS.AVATAR_APPEARANCE, update);
      },
    );
  }

  @SubscribeMessage(WORLD_SYNC_SOCKET_EVENTS.PING)
  handlePing(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): void {
    const parsed = WorldPingSchema.safeParse(body);
    if (!parsed.success) return;
    client.emit(WORLD_SYNC_SOCKET_EVENTS.PONG, {
      clientSentMs: parsed.data.clientSentMs,
      serverTimeMs: Date.now(),
    });
  }

  private async joinMap(client: WorldSyncSocket, body: unknown): Promise<void> {
    const account = client.data.account;
    const parsed = WorldJoinRequestSchema.safeParse(body);
    if (!account || !parsed.success) return;
    const { mapId } = parsed.data;
    const { snapshot, left, spawn, initialState } = await this.worldSync.join(
      client.id,
      account,
      mapId,
      Date.now(),
      parsed.data.characterId,
    );
    if (client.connected === false) {
      const cleanupLeft = await this.worldSync.leave(client.id);
      this.announceLeft(cleanupLeft);
      return;
    }
    if (client.data.mapId) {
      await client.leave(buildMapRoom(client.data.mapId));
    }
    this.announceLeft(left);
    client.data.mapId = mapId;
    await client.join(buildMapRoom(mapId));
    client.emit(WORLD_SYNC_SOCKET_EVENTS.SPAWN, spawn);
    client.emit(WORLD_SYNC_SOCKET_EVENTS.SNAPSHOT, snapshot);
    client
      .to(buildMapRoom(mapId))
      .emit(WORLD_SYNC_SOCKET_EVENTS.AVATAR_STATE, initialState);
  }

  private authenticateHandshake(
    client: WorldSyncSocket,
  ): Promise<WorldSocketIdentity | null> {
    const { origin, cookie } = client.handshake.headers;
    if (!isAllowedWebSocketOrigin(origin, this.edgePolicy)) {
      return Promise.resolve(null);
    }
    return this.sessionResolver.resolve(cookie);
  }

  private rejectConnection(
    client: WorldSyncSocket,
    code: WorldSyncErrorCode,
  ): void {
    this.slots.release(client.id);
    client.emit(WORLD_SYNC_SOCKET_EVENTS.SYNC_ERROR, { code });
    client.disconnect(true);
  }

  private announceLeft(left: WorldAvatarLeft | null): void {
    if (!left || !this.server) return;
    this.server
      .to(buildMapRoom(left.mapId))
      .emit(WORLD_SYNC_SOCKET_EVENTS.AVATAR_LEFT, left);
  }
}
