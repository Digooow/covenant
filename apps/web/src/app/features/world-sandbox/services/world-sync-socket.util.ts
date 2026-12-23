import {
  type CharacterAppearance,
  WORLD_SYNC_LIMITS,
  WORLD_SYNC_SOCKET_EVENTS,
  type WorldAvatarState,
  type WorldMapId,
  WorldPongSchema,
  getWorldMapLayout,
  nearestImage,
} from '@covenant/shared';
import type { Socket } from 'socket.io-client';
import type { RemoteAvatarView } from '../../../core/engine-ports/world-sandbox.port';
import { RemoteAvatarBuffer } from './remote-avatar-interpolation';

/** Visão reaproveitada a cada quadro: os campos mudam, o objeto não. */
type MutableRemoteAvatarView = { -readonly [K in keyof RemoteAvatarView]: RemoteAvatarView[K] };

export interface RemoteAvatarEntry {
  readonly username: string;
  readonly buffer: RemoteAvatarBuffer;
  readonly view: MutableRemoteAvatarView;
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

/** RTT acima disso é amostra inválida (aba suspensa, relógio pulou). */
const MAX_VALID_RTT_MS = 60_000;

/** Ping periódico do world-sync e a latência medida pelo `world:pong`. */
export class WorldSyncPingLoop {
  private timer: ReturnType<typeof setInterval> | null = null;
  latencyMs: number | null = null;

  start(socket: Socket): void {
    this.stop();
    const emitPing = (): void => {
      if (!socket.connected) return;
      socket.emit(WORLD_SYNC_SOCKET_EVENTS.PING, { clientSentMs: performance.now() });
    };
    emitPing();
    this.timer = setInterval(emitPing, WORLD_SYNC_LIMITS.PING_INTERVAL_MS);
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.latencyMs = null;
  }

  handlePong(raw: unknown, nowMs: number): void {
    const parsed = WorldPongSchema.safeParse(raw);
    if (!parsed.success) return;
    const rttMs = nowMs - parsed.data.clientSentMs;
    if (rttMs >= 0 && rttMs <= MAX_VALID_RTT_MS) this.latencyMs = Math.round(rttMs);
  }
}

/** Amostra a posição interpolada de cada avatar remoto reaproveitando `views` (sem alocar por frame). */
export function sampleRemoteAvatarsInto(
  remotes: ReadonlyMap<string, RemoteAvatarEntry>,
  views: RemoteAvatarView[],
  nowMs: number,
): readonly RemoteAvatarView[] {
  views.length = 0;
  for (const entry of remotes.values()) {
    const sample = entry.buffer.sampleInto(nowMs);
    if (!sample) continue;
    const view = entry.view;
    view.position = sample.position;
    view.yawRad = sample.yawRad;
    view.locomotion = sample.locomotion;
    view.appearance = entry.appearance;
    views.push(view);
  }
  return views;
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
  readonly onSyncError: (socket: Socket, raw: unknown) => void;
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
  socket.on(WORLD_SYNC_SOCKET_EVENTS.SYNC_ERROR, (raw: unknown) =>
    handlers.onSyncError(socket, raw),
  );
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
