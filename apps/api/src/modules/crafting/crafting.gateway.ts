import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import {
  CRAFT_SOCKET_EVENTS,
  CraftCharacterRequestSchema,
  CraftStartRequestSchema,
} from '@covenant/shared';
import type { WorldSyncSocket } from '../world/world-sync.gateway';
import { WorldJoinRateLimiter } from '../world/world-sync-join.util';
import { type CraftActor, CraftingService } from './crafting.service';
import type { CraftResult } from './crafting-outcome.util';

/** Pedidos de criação por socket a cada 10 s (começar, buscar e cancelar somados). */
export const CRAFT_EVENTS_PER_WINDOW = 12;
export const CRAFT_EVENTS_WINDOW_MS = 10_000;

/**
 * Criação pelo mesmo socket do mundo: a sessão já foi conferida no
 * handshake do `/ws/world-sync` e a posição usada no alcance é a
 * autoritativa desta conexão.
 */
@WebSocketGateway({ namespace: '/ws/world-sync' })
export class CraftingGateway implements OnGatewayDisconnect {
  private readonly limiter = new WorldJoinRateLimiter(
    CRAFT_EVENTS_PER_WINDOW,
    CRAFT_EVENTS_WINDOW_MS,
  );

  constructor(private readonly crafting: CraftingService) {}

  handleDisconnect(client: WorldSyncSocket): void {
    this.limiter.release(client.id);
  }

  @SubscribeMessage(CRAFT_SOCKET_EVENTS.START)
  async handleStart(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const actor = this.actorOf(client);
    const parsed = CraftStartRequestSchema.safeParse(body);
    if (!actor || !parsed.success) return;
    const result = await this.crafting.start(actor, parsed.data, Date.now());
    this.reply(client, CRAFT_SOCKET_EVENTS.STARTED, result);
  }

  @SubscribeMessage(CRAFT_SOCKET_EVENTS.COLLECT)
  async handleCollect(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const actor = this.actorOf(client);
    const parsed = CraftCharacterRequestSchema.safeParse(body);
    if (!actor || !parsed.success) return;
    const result = await this.crafting.collect(actor, parsed.data, Date.now());
    this.reply(client, CRAFT_SOCKET_EVENTS.DONE, result);
  }

  @SubscribeMessage(CRAFT_SOCKET_EVENTS.CANCEL)
  async handleCancel(
    @ConnectedSocket() client: WorldSyncSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const actor = this.actorOf(client);
    const parsed = CraftCharacterRequestSchema.safeParse(body);
    if (!actor || !parsed.success) return;
    const cancelled = await this.crafting.cancel(actor);
    client.emit(CRAFT_SOCKET_EVENTS.CANCELLED, { cancelled });
  }

  /** Sem sessão no socket ou acima do orçamento, o pedido é ignorado. */
  private actorOf(client: WorldSyncSocket): CraftActor | null {
    const account = client.data.account;
    if (!account) return null;
    if (!this.limiter.tryConsume(client.id, Date.now())) return null;
    return { connectionId: client.id, accountId: account.accountId };
  }

  private reply<T>(
    client: WorldSyncSocket,
    okEvent: string,
    result: CraftResult<T>,
  ): void {
    if (result.kind === 'ok') {
      client.emit(okEvent, result.value);
      return;
    }
    client.emit(CRAFT_SOCKET_EVENTS.ERROR, result.error);
  }
}
