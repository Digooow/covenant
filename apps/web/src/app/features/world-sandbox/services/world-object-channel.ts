import {
  WORLD_OBJECT_SOCKET_EVENTS,
  WorldObjectErrorSchema,
  type WorldObjectStateEvent,
  WorldObjectStateEventSchema,
  type WorldMapId,
} from '@covenant/shared';
import type { Socket } from 'socket.io-client';

type ObjectSocket = Pick<Socket, 'on' | 'emit' | 'connected'>;

export interface WorldObjectListeners {
  readonly onState: (event: WorldObjectStateEvent) => void;
  readonly onError: (message: string) => void;
  readonly onReconnect: () => void;
}

/** Conversa sobre os objetos fixos (árvore cortada) no mesmo socket da sincronização do mundo. */
export class WorldObjectChannel {
  private socket: ObjectSocket | null = null;
  private mapId: WorldMapId | null = null;
  private listeners: WorldObjectListeners | null = null;

  attach(socket: ObjectSocket, mapId: WorldMapId): void {
    this.socket = socket;
    this.mapId = mapId;
    socket.on('connect', () => this.listeners?.onReconnect());
    socket.on(WORLD_OBJECT_SOCKET_EVENTS.STATE, (raw: unknown) => {
      const event = WorldObjectStateEventSchema.safeParse(raw);
      if (event.success && event.data.mapId === mapId) this.listeners?.onState(event.data);
    });
    socket.on(WORLD_OBJECT_SOCKET_EVENTS.ERROR, (raw: unknown) => {
      const error = WorldObjectErrorSchema.safeParse(raw);
      if (error.success) this.listeners?.onError(error.data.message);
    });
  }

  listen(listeners: WorldObjectListeners): () => void {
    this.listeners = listeners;
    return () => {
      if (this.listeners === listeners) this.listeners = null;
    };
  }

  /** `false` quando não há conexão: quem decide o corte é o servidor. */
  cut(objectId: string): boolean {
    if (!this.socket?.connected || !this.mapId) return false;
    this.socket.emit(WORLD_OBJECT_SOCKET_EVENTS.CUT, { mapId: this.mapId, objectId });
    return true;
  }
}
