import {
  type CharacterAppearance,
  WORLD_SYNC_LIMITS,
  WORLD_SYNC_SOCKET_EVENTS,
  type WorldAvatarState,
  type WorldMapId,
  getWorldMapLayout,
  nearestImage,
} from '@covenant/shared';
import type { Socket } from 'socket.io-client';
import type { RemoteAvatarView } from '../../../core/engine-ports/world-sandbox.port';
import { RemoteAvatarBuffer } from './remote-avatar-interpolation';

export interface RemoteAvatarEntry {
  readonly username: string;
  readonly buffer: RemoteAvatarBuffer;
  readonly view: RemoteAvatarView;
  appearance?: CharacterAppearance;
}

export class NetworkMessageRateWindow {
  private readonly timestampsMs: number[] = [];
  private head = 0;

  record(nowMs: number): void {
    this.timestampsMs.push(nowMs);
    this.prune(nowMs);
  }

  count(nowMs: number): number {
    this.prune(nowMs);
    return this.timestampsMs.length - this.head;
  }

  private prune(nowMs: number): void {
    const cutoff = nowMs - 1_000;
    while (
      this.head < this.timestampsMs.length &&
      (this.timestampsMs[this.head] ?? nowMs) < cutoff
    ) {
      this.head += 1;
    }
    if (this.head > 64 && this.head * 2 >= this.timestampsMs.length) {
      this.timestampsMs.splice(0, this.head);
      this.head = 0;
    }
  }
}

export function upsertRemoteAvatarEntry(
  remotes: Map<string, RemoteAvatarEntry>,
  state: WorldAvatarState,
  nowMs: number,
): void {
  const existing = remotes.get(state.accountId);
  const entry: RemoteAvatarEntry = existing ?? {
    username: state.username,
    buffer: new RemoteAvatarBuffer(
      WORLD_SYNC_LIMITS.REMOTE_INTERPOLATION_DELAY_MS,
      (previous, next) => nearestImage(getWorldMapLayout(state.mapId), previous, next),
    ),
    appearance: state.appearance,
    view: {
      accountId: state.accountId,
      username: state.username,
      position: state.position,
      yawRad: state.yawRad,
      locomotion: state.locomotion,
      appearance: state.appearance,
    },
  };
  if (existing && state.appearance) {
    existing.appearance = state.appearance;
  }
  entry.buffer.push(state, nowMs);
  remotes.set(state.accountId, entry);
}

export interface WorldSyncSocketHandlers {
  readonly mapId: WorldMapId;
  readonly getCharacterId: () => string | null;
  readonly onOnline: () => void;
  readonly onDisconnect: () => void;
  readonly onConnectError: (err: Error, socket: Socket) => void;
  readonly onSyncError: (socket: Socket) => void;
  readonly onSpawn: (raw: unknown) => void;
  readonly onSnapshot: (raw: unknown) => void;
  readonly onAvatarState: (raw: unknown) => void;
  readonly onAvatarAppearance: (raw: unknown) => void;
  readonly onAvatarLeft: (raw: unknown) => void;
  readonly onCorrection: (raw: unknown) => void;
  readonly onTeleported: (raw: unknown) => void;
  readonly onPong: (raw: unknown) => void;
}

export function attachWorldSyncSocketHandlers(
  socket: Socket,
  handlers: WorldSyncSocketHandlers,
): void {
  socket.on('connect', () => {
    handlers.onOnline();
    const characterId = handlers.getCharacterId();
    socket.emit(WORLD_SYNC_SOCKET_EVENTS.JOIN, {
      mapId: handlers.mapId,
      ...(characterId ? { characterId } : {}),
    });
  });
  socket.on('disconnect', () => handlers.onDisconnect());
  socket.on('connect_error', (err: Error) => handlers.onConnectError(err, socket));
  socket.on(WORLD_SYNC_SOCKET_EVENTS.SYNC_ERROR, () => handlers.onSyncError(socket));
  socket.on(WORLD_SYNC_SOCKET_EVENTS.SPAWN, (raw: unknown) => handlers.onSpawn(raw));
  socket.on(WORLD_SYNC_SOCKET_EVENTS.SNAPSHOT, (raw: unknown) => handlers.onSnapshot(raw));
  socket.on(WORLD_SYNC_SOCKET_EVENTS.AVATAR_STATE, (raw: unknown) => handlers.onAvatarState(raw));
  socket.on(WORLD_SYNC_SOCKET_EVENTS.AVATAR_APPEARANCE, (raw: unknown) =>
    handlers.onAvatarAppearance(raw),
  );
  socket.on(WORLD_SYNC_SOCKET_EVENTS.AVATAR_LEFT, (raw: unknown) => handlers.onAvatarLeft(raw));
  socket.on(WORLD_SYNC_SOCKET_EVENTS.MOVE_CORRECTED, (raw: unknown) => handlers.onCorrection(raw));
  socket.on(WORLD_SYNC_SOCKET_EVENTS.TELEPORTED, (raw: unknown) => handlers.onTeleported(raw));
  socket.on(WORLD_SYNC_SOCKET_EVENTS.PONG, (raw: unknown) => handlers.onPong(raw));
}
