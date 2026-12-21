import { type OnModuleDestroy } from '@nestjs/common';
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
  WORLD_SYNC_SOCKET_EVENTS,
  type WorldAvatarLeft,
  WorldJoinRequestSchema,
  type WorldMapId,
  WorldMoveIntentSchema,
  WorldPingSchema,
  WorldTeleportRequestSchema,
} from '@covenant/shared';
import type { DefaultEventsMap, Server, Socket } from 'socket.io';
import {
  isAllowedWebSocketOrigin,
  resolveSocketClientIp,
} from './world.gateway';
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
  cors: {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      callback(null, isAllowedWebSocketOrigin(origin));
    },
    credentials: true,
  },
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

  private readonly connectionsByIp = new Map<string, number>();
  private readonly socketIpMap = new Map<string, string>();
  private readonly joinChains = new Map<string, Promise<void>>();
  private totalConnections = 0;
  private unsubscribeRevocations?: () => void;

  constructor(
    private readonly sessionResolver: WorldSocketSessionResolver,
    private readonly worldSync: WorldSyncService,
    private readonly revocations: SessionRevocationNotifier,
  ) {}

  afterInit(server: Server): void {
    this.unsubscribeRevocations = this.revocations.subscribe((revocation) => {
      dropRevokedWorldSockets(this.server ?? server, revocation);
    });
    server.use((socket, next) => {
      void this.authenticateHandshake(socket as WorldSyncSocket)
        .then((account) => {
          if (!account) {
            next(new Error('UNAUTHENTICATED'));
            return;
          }
          (socket as WorldSyncSocket).data.account = account;
          next();
        })
        .catch(() => next(new Error('UNAUTHENTICATED')));
    });
  }

  async handleConnection(client: WorldSyncSocket): Promise<void> {
    const ip = resolveSocketClientIp(client);
    if (!this.reserveConnectionSlot(client.id, ip)) {
      client.emit(WORLD_SYNC_SOCKET_EVENTS.SYNC_ERROR, {
        code: 'CONNECTION_LIMIT',
      });
      client.disconnect(true);
      return;
    }
    try {
      const account =
        client.data.account ?? (await this.authenticateHandshake(client));
      if (!account) {
        this.releaseConnectionSlot(client.id);
        client.emit(WORLD_SYNC_SOCKET_EVENTS.SYNC_ERROR, {
          code: 'UNAUTHENTICATED',
        });
        client.disconnect(true);
        return;
      }
      client.data.account = account;
      await client.join([
        buildAccountRoom(account.accountId),
        buildFamilyRoom(account.familyId),
      ]);
    } catch (error) {
      this.releaseConnectionSlot(client.id);
      throw error;
    }
  }

  onModuleDestroy(): void {
    this.unsubscribeRevocations?.();
  }

  async handleDisconnect(client: WorldSyncSocket): Promise<void> {
    this.releaseConnectionSlot(client.id);
    const left = await this.worldSync.leave(client.id);
    this.announceLeft(left);
  }

  /**
   * Dois `world:join` seguidos no mesmo socket rodam um depois do outro: em
   * paralelo, os dois entravam em salas de mapa e só um saía.
   */
  @SubscribeMessage(WORLD_SYNC_SOCKET_EVENTS.JOIN)
  async handleJoin(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const previous = this.joinChains.get(client.id) ?? Promise.resolve();
    const current = previous.then(() => this.joinMap(client, body));
    const settled = current.catch(() => undefined);
    this.joinChains.set(client.id, settled);
    try {
      await current;
    } finally {
      if (this.joinChains.get(client.id) === settled) {
        this.joinChains.delete(client.id);
      }
    }
  }

  @SubscribeMessage(WORLD_SYNC_SOCKET_EVENTS.MOVE)
  async handleMove(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const parsed = WorldMoveIntentSchema.safeParse(body);
    if (!parsed.success) {
      return;
    }
    const outcome = await this.worldSync.move(
      client.id,
      parsed.data,
      Date.now(),
    );
    if (outcome.kind === 'ignored') {
      return;
    }
    client
      .to(buildMapRoom(outcome.state.mapId))
      .emit(WORLD_SYNC_SOCKET_EVENTS.AVATAR_STATE, outcome.state);
    if (outcome.correction) {
      client.emit(WORLD_SYNC_SOCKET_EVENTS.MOVE_CORRECTED, outcome.correction);
    }
  }

  @SubscribeMessage(WORLD_SYNC_SOCKET_EVENTS.TELEPORT)
  async handleTeleport(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const parsed = WorldTeleportRequestSchema.safeParse(body);
    if (!parsed.success) {
      return;
    }
    const outcome = await this.worldSync.teleport(
      client.id,
      parsed.data,
      Date.now(),
    );
    if (outcome.kind === 'ignored') {
      return;
    }
    client
      .to(buildMapRoom(outcome.state.mapId))
      .emit(WORLD_SYNC_SOCKET_EVENTS.AVATAR_STATE, outcome.state);
    client.emit(WORLD_SYNC_SOCKET_EVENTS.TELEPORTED, outcome.arrival);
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
    if (!account || !parsed.success) {
      return;
    }
    const { mapId } = parsed.data;
    const { snapshot, left, spawn, initialState } = await this.worldSync.join(
      client.id,
      account,
      mapId,
      Date.now(),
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
    if (!isAllowedWebSocketOrigin(origin)) {
      return Promise.resolve(null);
    }
    return this.sessionResolver.resolve(cookie).catch(() => null);
  }

  private reserveConnectionSlot(clientId: string, ip: string): boolean {
    if (this.socketIpMap.has(clientId)) {
      return true;
    }
    const ipCount = this.connectionsByIp.get(ip) ?? 0;
    if (this.totalConnections >= MAX_SYNC_TOTAL || ipCount >= MAX_SYNC_PER_IP) {
      return false;
    }
    this.socketIpMap.set(clientId, ip);
    this.connectionsByIp.set(ip, ipCount + 1);
    this.totalConnections += 1;
    return true;
  }

  private releaseConnectionSlot(clientId: string): void {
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

  private announceLeft(left: WorldAvatarLeft | null): void {
    if (!left || !this.server) {
      return;
    }
    this.server
      .to(buildMapRoom(left.mapId))
      .emit(WORLD_SYNC_SOCKET_EVENTS.AVATAR_LEFT, left);
  }
}
