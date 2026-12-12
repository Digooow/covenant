import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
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
  WorldTeleportRequestSchema,
} from '@covenant/shared';
import type { DefaultEventsMap, Server, Socket } from 'socket.io';
import { isAllowedWebSocketOrigin } from './world.gateway';
import {
  type WorldSocketAccount,
  WorldSocketSessionResolver,
} from './world-socket-session.resolver';
import { WorldSyncService } from './world-sync.service';

interface WorldSyncSocketData {
  account?: WorldSocketAccount;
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
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server?: Server;

  constructor(
    private readonly sessionResolver: WorldSocketSessionResolver,
    private readonly worldSync: WorldSyncService,
  ) {}

  async handleConnection(client: WorldSyncSocket): Promise<void> {
    const { origin, cookie } = client.handshake.headers;
    const account = isAllowedWebSocketOrigin(origin)
      ? await this.sessionResolver.resolve(cookie).catch(() => null)
      : null;
    if (!account) {
      client.emit(WORLD_SYNC_SOCKET_EVENTS.SYNC_ERROR, {
        code: 'UNAUTHENTICATED',
      });
      client.disconnect(true);
      return;
    }
    client.data.account = account;
  }

  async handleDisconnect(client: WorldSyncSocket): Promise<void> {
    const left = await this.worldSync.leave(client.id);
    this.announceLeft(left);
  }

  @SubscribeMessage(WORLD_SYNC_SOCKET_EVENTS.JOIN)
  async handleJoin(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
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

  private announceLeft(left: WorldAvatarLeft | null): void {
    if (!left || !this.server) {
      return;
    }
    this.server
      .to(buildMapRoom(left.mapId))
      .emit(WORLD_SYNC_SOCKET_EVENTS.AVATAR_LEFT, left);
  }
}
