import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  GATHER_RULES,
  GATHER_SOCKET_EVENTS,
  GatherCancelIntentSchema,
  type GatherErrorCode,
  GatherStartIntentSchema,
} from '@covenant/shared';
import type { Server } from 'socket.io';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import {
  buildMapRoom,
  type WorldSyncSocket,
} from '../world/world-sync.gateway';
import {
  type WorldSocketActor,
  resolveWorldActionActor,
  runGuardedSocketAction,
} from '../world/world-sync-handshake.util';
import { WorldJoinRateLimiter } from '../world/world-sync-join.util';
import { GatheringService, gatherError } from './gathering.service';

export const GATHER_RATE_WINDOW_MS = 1_000;

interface PendingTimer {
  readonly timer: NodeJS.Timeout;
  readonly nodeId: string;
  readonly characterId: string;
  readonly accountId: string;
}

/**
 * Coleta autoritativa sobre `/ws/world-sync`: rate limit de 2 ações/s por socket,
 * validação Zod `.strict()` e timers com limpeza obrigatória no cancel/disconnect.
 */
@WebSocketGateway({ namespace: '/ws/world-sync' })
export class GatheringGateway implements OnGatewayDisconnect {
  @WebSocketServer()
  server?: Server;

  private readonly limiter = new WorldJoinRateLimiter(
    GATHER_RULES.MAX_ACTIONS_PER_SEC,
    GATHER_RATE_WINDOW_MS,
  );
  private readonly pendingTimers = new Map<string, PendingTimer>();

  constructor(
    private readonly gathering: GatheringService,
    private readonly logger: StructuredLoggerService,
  ) {}

  handleDisconnect(client: WorldSyncSocket): void {
    this.limiter.release(client.id);
    const prefix = `${client.id}:`;
    for (const [key, entry] of this.pendingTimers) {
      if (!key.startsWith(prefix)) continue;
      clearTimeout(entry.timer);
      this.pendingTimers.delete(key);
    }
  }

  @SubscribeMessage(GATHER_SOCKET_EVENTS.START)
  async handleStart(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const actor = this.actorOf(client);
    if (!actor) return;
    const parsed = GatherStartIntentSchema.safeParse(body);
    if (!parsed.success) {
      this.emitError(client, 'invalid_request');
      return;
    }
    await this.runGuarded(client, GATHER_SOCKET_EVENTS.START, async () => {
      const result = await this.gathering.start(actor, parsed.data, Date.now());
      if (result.kind !== 'ok') {
        client.emit(GATHER_SOCKET_EVENTS.ERROR, result.error);
        return;
      }
      client.emit(GATHER_SOCKET_EVENTS.PROGRESS, result.value);
      this.scheduleCompletion(
        client,
        actor,
        parsed.data,
        result.value.durationMs,
      );
    });
  }

  @SubscribeMessage(GATHER_SOCKET_EVENTS.CANCEL)
  async handleCancel(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const actor = this.actorOf(client);
    if (!actor) return;
    const parsed = GatherCancelIntentSchema.safeParse(body);
    if (!parsed.success) {
      this.emitError(client, 'invalid_request');
      return;
    }
    this.clearTimer(client.id, parsed.data.nodeId);
    await this.runGuarded(client, GATHER_SOCKET_EVENTS.CANCEL, async () => {
      const result = await this.gathering.cancel(actor, parsed.data);
      client.emit(GATHER_SOCKET_EVENTS.CANCELLED, result);
    });
  }

  private scheduleCompletion(
    client: WorldSyncSocket,
    actor: WorldSocketActor,
    request: { readonly characterId: string; readonly nodeId: string },
    durationMs: number,
  ): void {
    this.clearTimer(client.id, request.nodeId);
    const key = `${client.id}:${request.nodeId}`;
    const timer = setTimeout(() => {
      this.pendingTimers.delete(key);
      void this.runGuarded(client, GATHER_SOCKET_EVENTS.DONE, async () => {
        const result = await this.gathering.complete(
          actor,
          request,
          Date.now(),
        );
        if (result.kind !== 'ok') {
          client.emit(GATHER_SOCKET_EVENTS.ERROR, result.error);
          return;
        }
        client.emit(GATHER_SOCKET_EVENTS.DONE, result.value.done);
        const mapId = client.data.mapId;
        if (this.server && mapId) {
          this.server
            .to(buildMapRoom(mapId))
            .emit(
              GATHER_SOCKET_EVENTS.RESOURCE_STATE,
              result.value.resourceState,
            );
        } else {
          client.emit(
            GATHER_SOCKET_EVENTS.RESOURCE_STATE,
            result.value.resourceState,
          );
        }
      });
    }, durationMs);
    this.pendingTimers.set(key, {
      timer,
      nodeId: request.nodeId,
      characterId: request.characterId,
      accountId: actor.accountId,
    });
  }

  private clearTimer(socketId: string, nodeId: string): void {
    const key = `${socketId}:${nodeId}`;
    const existing = this.pendingTimers.get(key);
    if (!existing) return;
    clearTimeout(existing.timer);
    this.pendingTimers.delete(key);
  }

  private actorOf(client: WorldSyncSocket): WorldSocketActor | null {
    return resolveWorldActionActor({
      client,
      limiter: this.limiter,
      onUnauthenticated: () => this.emitError(client, 'unauthenticated'),
      onRateLimited: () => this.emitError(client, 'rate_limited'),
    });
  }

  private runGuarded(
    client: WorldSyncSocket,
    event: string,
    action: () => Promise<void>,
  ): Promise<void> {
    return runGuardedSocketAction({
      logger: this.logger,
      context: GatheringGateway.name,
      errorCode: 'GATHER_GATEWAY_HANDLER_FAILED',
      label: 'Gathering',
      event,
      action,
      onFailure: () => this.emitError(client, 'unavailable'),
    });
  }

  private emitError(client: WorldSyncSocket, code: GatherErrorCode): void {
    client.emit(GATHER_SOCKET_EVENTS.ERROR, gatherError(code));
  }
}
