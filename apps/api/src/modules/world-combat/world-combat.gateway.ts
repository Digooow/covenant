import { type OnModuleDestroy } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  COMBAT_REALTIME,
  COMBAT_SOCKET_EVENTS,
  CombatAttackIntentSchema,
  CombatDodgeIntentSchema,
  CombatGuardIntentSchema,
  type CombatSyncErrorCode,
} from '@covenant/shared';
import type { Server } from 'socket.io';
import type { z } from 'zod';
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
import { WorldSyncService } from '../world/world-sync.service';
import { WorldCombatSimulationService } from './world-combat-simulation.service';
import { type CombatActionResult, combatSyncError } from './world-combat.types';

export const COMBAT_RATE_WINDOW_MS = 1_000;

/**
 * Handlers de combate em tempo real sobre `/ws/world-sync` (`MEL-43`):
 * rate limit independente de 10 intenções/s por socket e validação Zod `.strict()`.
 */
@WebSocketGateway({ namespace: '/ws/world-sync' })
export class WorldCombatGateway
  implements OnGatewayInit, OnGatewayDisconnect, OnModuleDestroy
{
  @WebSocketServer()
  server?: Server;

  private readonly limiter = new WorldJoinRateLimiter(
    COMBAT_REALTIME.MAX_INTENTS_PER_SEC,
    COMBAT_RATE_WINDOW_MS,
  );

  constructor(
    private readonly simulation: WorldCombatSimulationService,
    private readonly worldSync: WorldSyncService,
    private readonly logger: StructuredLoggerService,
  ) {}

  afterInit(): void {
    this.simulation.setEmitter({
      toRegion: (mapId, _regionKey, event, payload) => {
        this.server?.to(buildMapRoom(mapId)).emit(event, payload);
      },
      toPlayer: (socketId, event, payload) => {
        this.server?.to(socketId).emit(event, payload);
      },
    });
  }

  onModuleDestroy(): void {
    this.simulation.setEmitter(null);
  }

  handleDisconnect(client: WorldSyncSocket): void {
    this.limiter.release(client.id);
    const accountId = client.data.account?.accountId;
    if (accountId) {
      this.simulation.markPlayerDisconnected(accountId, Date.now());
    }
  }

  @SubscribeMessage(COMBAT_SOCKET_EVENTS.ATTACK)
  handleAttack(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    return this.dispatchIntent(
      client,
      COMBAT_SOCKET_EVENTS.ATTACK,
      CombatAttackIntentSchema,
      body,
      true,
      (actor, data) =>
        this.simulation.handleAttack(actor.accountId, data, Date.now()),
    );
  }

  @SubscribeMessage(COMBAT_SOCKET_EVENTS.GUARD)
  handleGuard(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    return this.dispatchIntent(
      client,
      COMBAT_SOCKET_EVENTS.GUARD,
      CombatGuardIntentSchema,
      body,
      false,
      (actor, data) =>
        this.simulation.handleGuard(actor.accountId, data, Date.now()),
    );
  }

  @SubscribeMessage(COMBAT_SOCKET_EVENTS.DODGE)
  handleDodge(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    return this.dispatchIntent(
      client,
      COMBAT_SOCKET_EVENTS.DODGE,
      CombatDodgeIntentSchema,
      body,
      true,
      (actor, data) =>
        this.simulation.handleDodge(actor.accountId, data, Date.now()),
    );
  }

  private async dispatchIntent<T>(
    client: WorldSyncSocket,
    event: string,
    schema: z.ZodType<T>,
    body: unknown,
    syncPosition: boolean,
    execute: (actor: WorldSocketActor, data: T) => CombatActionResult,
  ): Promise<void> {
    const actor = this.actorOf(client);
    if (!actor) return;
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      this.emitError(client, 'invalid_request');
      return;
    }
    await this.runGuarded(client, event, () => {
      if (syncPosition) this.syncPositionFromWorld(actor);
      const res = execute(actor, parsed.data);
      if (!res.ok && res.error) {
        client.emit(COMBAT_SOCKET_EVENTS.SYNC_ERROR, res.error);
      }
      return Promise.resolve();
    });
  }

  private syncPositionFromWorld(actor: WorldSocketActor): void {
    const pos = this.worldSync.positionOf(actor.connectionId);
    if (!pos) return;
    this.simulation.updatePlayerPosition(
      actor.accountId,
      pos.mapId,
      pos.position,
    );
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
      context: WorldCombatGateway.name,
      errorCode: 'WORLD_COMBAT_GATEWAY_HANDLER_FAILED',
      label: 'WorldCombat',
      event,
      action,
      onFailure: () => this.emitError(client, 'unavailable'),
    });
  }

  private emitError(client: WorldSyncSocket, code: CombatSyncErrorCode): void {
    client.emit(COMBAT_SOCKET_EVENTS.SYNC_ERROR, combatSyncError(code));
  }
}
