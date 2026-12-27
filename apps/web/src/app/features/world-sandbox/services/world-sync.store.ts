import { isPlatformBrowser } from '@angular/common';
import { Injectable, Injector, OnDestroy, PLATFORM_ID, inject, signal } from '@angular/core';
import {
  WORLD_SYNC_LIMITS,
  WORLD_SYNC_SOCKET_EVENTS,
  WorldAvatarAppearanceSchema,
  WorldAvatarLeftSchema,
  WorldAvatarStateSchema,
  type WorldMapId,
  WorldMoveCorrectionSchema,
  WorldPresenceSnapshotSchema,
  WorldSpawnSchema,
  WorldTeleportedSchema,
  type WorldPlanarPoint,
  type WorldVector3,
  getWorldMapLayout,
  resolveTeleportLanding,
} from '@covenant/shared';
import type { Socket } from 'socket.io-client';
import type { WorldPerfNetworkMetrics } from '../../../core/engine-ports/world-perf.port';
import type {
  LocalAvatarFrame,
  RemoteAvatarView,
  WorldSyncPort,
} from '../../../core/engine-ports/world-sandbox.port';
import {
  NetworkMessageRateWindow,
  type RemoteAvatarEntry,
  WorldSyncPingLoop,
  attachWorldSyncSocketHandlers,
  sampleRemoteAvatarsInto,
  upsertRemoteAvatarEntry,
} from './world-sync-socket.util';
import { WorldObjectChannel } from './world-object-channel';
import {
  WorldSyncRecoveryController,
  type WorldSyncFailureStatus,
  classifyConnectError,
  classifySyncError,
  createWorldSyncSessionRefresher,
} from './world-sync-recovery.util';

export type WorldSyncStatus = 'idle' | 'connecting' | 'online' | 'offline' | 'unauthenticated';

const SEND_INTERVAL_MS = 1000 / WORLD_SYNC_LIMITS.CLIENT_SEND_RATE_HZ;
const TELEPORT_REPLY_TIMEOUT_MS = 2_000;

@Injectable()
export class WorldSyncStore implements WorldSyncPort, OnDestroy {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly recovery = new WorldSyncRecoveryController({
    refreshSession: createWorldSyncSessionRefresher(inject(Injector)),
    reconnect: () => {
      this.socket?.connect();
    },
    giveUp: (status) => this.teardownSocket(status),
    setStatus: (status) => this.statusSignal.set(status),
  });
  private socket: Socket | null = null;
  private mapId: WorldMapId | null = null;
  private characterId: string | null = null;
  private syncedLookKey: string | null = null;
  private seq = 0;
  private lastSentMs = Number.NEGATIVE_INFINITY;
  private pendingCorrection: WorldVector3 | null = null;
  private pendingTeleport: WorldVector3 | null = null;
  private teleportAwaitedUntilMs = Number.NEGATIVE_INFINITY;
  private spawned = false;
  private connecting = false;
  private destroyed = false;
  private readonly remotes = new Map<string, RemoteAvatarEntry>();
  private readonly remoteViews: RemoteAvatarView[] = [];
  private readonly messageWindow = new NetworkMessageRateWindow();
  private readonly ping = new WorldSyncPingLoop();

  /** Objetos fixos do mundo (cortar árvore) no mesmo socket. */
  readonly objects = new WorldObjectChannel();

  private readonly statusSignal = signal<WorldSyncStatus>('idle');
  private readonly remoteCountSignal = signal(0);
  private readonly restoredSignal = signal(false);
  readonly status = this.statusSignal.asReadonly();
  readonly remoteCount = this.remoteCountSignal.asReadonly();
  readonly restoredPosition = this.restoredSignal.asReadonly();

  connect(mapId: WorldMapId, characterId?: string | null, lookKey?: string | null): void {
    if (!this.isBrowser || this.socket || this.connecting || this.destroyed) return;
    this.mapId = mapId;
    // Sem personagem no argumento, mantém o que `syncAppearance()` já guardou.
    const changed = !!characterId && characterId !== this.characterId;
    this.characterId = characterId ?? this.characterId;
    if (characterId) this.syncedLookKey = lookKey ?? (changed ? null : this.syncedLookKey);
    this.statusSignal.set('connecting');
    void this.openSocket(mapId);
  }

  syncAppearance(characterId: string | null | undefined, lookKey: string): void {
    if (!this.isBrowser || this.destroyed || !characterId) return;
    const sameSelection = this.characterId === characterId && this.syncedLookKey === lookKey;
    this.characterId = characterId;
    this.syncedLookKey = lookKey;
    if (sameSelection || !this.socket?.connected || !this.spawned || !this.mapId) return;
    this.socket.emit(WORLD_SYNC_SOCKET_EVENTS.APPEARANCE_UPDATE, {
      mapId: this.mapId,
      characterId,
    });
  }

  publishLocalFrame(frame: LocalAvatarFrame, nowMs: number): void {
    if (!this.socket?.connected || !this.mapId || !this.spawned) return;
    if (nowMs < this.teleportAwaitedUntilMs) return;
    if (nowMs - this.lastSentMs < SEND_INTERVAL_MS) return;
    this.lastSentMs = nowMs;
    this.seq += 1;
    this.messageWindow.record(nowMs);
    this.socket.emit(WORLD_SYNC_SOCKET_EVENTS.MOVE, {
      mapId: this.mapId,
      seq: this.seq,
      position: frame.position,
      velocity: frame.velocity,
      yawRad: frame.yawRad,
      locomotion: frame.locomotion,
    });
  }

  sampleRemoteAvatars(nowMs: number): readonly RemoteAvatarView[] {
    return sampleRemoteAvatarsInto(this.remotes, this.remoteViews, nowMs);
  }

  readNetworkMetrics(): WorldPerfNetworkMetrics {
    return {
      remotePlayers: this.remotes.size,
      messagesPerSec: this.messageWindow.count(performance.now()),
      latencyMs: this.ping.latencyMs,
    };
  }

  consumeCorrection(): WorldVector3 | null {
    const correction = this.pendingCorrection;
    this.pendingCorrection = null;
    return correction;
  }

  /** Já se sabe onde o herói nasce: veio o spawn do servidor ou a sincronização caiu para o modo solo. */
  spawnSettled(): boolean {
    const status = this.statusSignal();
    return this.spawned || status === 'offline' || status === 'unauthenticated';
  }

  requestTeleport(target: WorldPlanarPoint, nowMs = performance.now()): void {
    if (!this.mapId) return;
    if (!this.socket?.connected || !this.spawned) {
      this.pendingTeleport = resolveTeleportLanding(getWorldMapLayout(this.mapId), target);
      return;
    }
    this.teleportAwaitedUntilMs = nowMs + TELEPORT_REPLY_TIMEOUT_MS;
    this.socket.emit(WORLD_SYNC_SOCKET_EVENTS.TELEPORT, {
      mapId: this.mapId,
      seq: this.seq,
      target,
    });
  }

  consumeTeleport(): WorldVector3 | null {
    const arrival = this.pendingTeleport;
    this.pendingTeleport = null;
    return arrival;
  }

  handleTeleported(raw: unknown): void {
    const parsed = WorldTeleportedSchema.safeParse(raw);
    if (!parsed.success || parsed.data.mapId !== this.mapId) return;
    this.seq = Math.max(this.seq, parsed.data.seq);
    this.pendingCorrection = null;
    this.pendingTeleport = parsed.data.position;
    this.teleportAwaitedUntilMs = Number.NEGATIVE_INFINITY;
    this.lastSentMs = Number.NEGATIVE_INFINITY;
  }

  handleSnapshot(raw: unknown, nowMs = performance.now()): void {
    const parsed = WorldPresenceSnapshotSchema.safeParse(raw);
    if (!parsed.success || parsed.data.mapId !== this.mapId) return;
    this.messageWindow.record(nowMs);
    this.remotes.clear();
    for (const avatar of parsed.data.avatars) upsertRemoteAvatarEntry(this.remotes, avatar, nowMs);
    this.remoteCountSignal.set(this.remotes.size);
  }

  handleAvatarState(raw: unknown, nowMs = performance.now()): void {
    const parsed = WorldAvatarStateSchema.safeParse(raw);
    if (!parsed.success || parsed.data.mapId !== this.mapId) return;
    this.messageWindow.record(nowMs);
    upsertRemoteAvatarEntry(this.remotes, parsed.data, nowMs);
    this.remoteCountSignal.set(this.remotes.size);
  }

  handleAvatarAppearance(raw: unknown, nowMs = performance.now()): void {
    const parsed = WorldAvatarAppearanceSchema.safeParse(raw);
    if (!parsed.success || parsed.data.mapId !== this.mapId) return;
    const entry = this.remotes.get(parsed.data.accountId);
    if (!entry) return;
    this.messageWindow.record(nowMs);
    entry.appearance = parsed.data.appearance;
  }

  handleAvatarLeft(raw: unknown): void {
    const parsed = WorldAvatarLeftSchema.safeParse(raw);
    if (!parsed.success || parsed.data.mapId !== this.mapId) return;
    this.remotes.delete(parsed.data.accountId);
    this.remoteCountSignal.set(this.remotes.size);
  }

  handleSpawn(raw: unknown): void {
    const parsed = WorldSpawnSchema.safeParse(raw);
    if (!parsed.success || parsed.data.mapId !== this.mapId) return;
    this.pendingCorrection = parsed.data.position;
    this.restoredSignal.set(parsed.data.restored);
    this.spawned = true;
  }

  handleCorrection(raw: unknown): void {
    const parsed = WorldMoveCorrectionSchema.safeParse(raw);
    if (!parsed.success) return;
    const { mapId } = parsed.data;
    if (mapId !== undefined && mapId !== this.mapId) return;
    this.pendingCorrection = parsed.data.position;
  }

  handlePong(raw: unknown, nowMs = performance.now()): void {
    this.ping.handlePong(raw, nowMs);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.connecting = false;
    this.teardownSocket('offline');
  }

  /** Derruba o socket por completo: sem isso `connect()` ficava travado até sair da rota. */
  private teardownSocket(status: WorldSyncFailureStatus): void {
    this.recovery.cancel();
    this.ping.stop();
    const socket = this.socket;
    this.socket = null;
    this.spawned = false;
    this.remotes.clear();
    this.remoteCountSignal.set(0);
    if (!this.destroyed) this.statusSignal.set(status);
    socket?.disconnect();
  }

  private async openSocket(mapId: WorldMapId): Promise<void> {
    if (this.connecting || this.socket || this.destroyed) return;
    this.connecting = true;
    try {
      const { io } = await import('socket.io-client');
      if (this.destroyed || this.socket) return;
      const socket = io('/ws/world-sync', {
        withCredentials: true,
        transports: ['websocket', 'polling'],
      });
      attachWorldSyncSocketHandlers(socket, {
        mapId,
        getCharacterId: () => this.characterId,
        onOnline: () => {
          this.recovery.markOnline();
          this.statusSignal.set('online');
          this.lastSentMs = Number.NEGATIVE_INFINITY;
          this.ping.start(socket);
        },
        onDisconnect: () => {
          this.spawned = false;
          this.ping.stop();
          if (this.statusSignal() !== 'unauthenticated') this.statusSignal.set('offline');
          this.remotes.clear();
          this.remoteCountSignal.set(0);
        },
        onConnectError: (err, activeSocket) => {
          const rejection = classifyConnectError(err);
          if (!rejection) {
            if (this.statusSignal() === 'connecting') this.statusSignal.set('offline');
            return;
          }
          this.ping.stop();
          activeSocket.disconnect();
          this.recovery.handleRejection(rejection);
        },
        onSyncError: (activeSocket, raw) => {
          this.ping.stop();
          this.recovery.handleRejection(classifySyncError(raw));
          activeSocket.disconnect();
        },
        onSpawn: (raw) => this.handleSpawn(raw),
        onSnapshot: (raw) => this.handleSnapshot(raw),
        onAvatarState: (raw) => this.handleAvatarState(raw),
        onAvatarAppearance: (raw) => this.handleAvatarAppearance(raw),
        onAvatarLeft: (raw) => this.handleAvatarLeft(raw),
        onCorrection: (raw) => this.handleCorrection(raw),
        onTeleported: (raw) => this.handleTeleported(raw),
        onPong: (raw) => this.handlePong(raw),
      });
      this.objects.attach(socket, mapId);
      this.socket = socket;
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.warn(`[WorldSyncStore] Falha ao abrir WebSocket (${reason}).`);
      if (!this.destroyed) this.statusSignal.set('offline');
    } finally {
      this.connecting = false;
    }
  }
}
