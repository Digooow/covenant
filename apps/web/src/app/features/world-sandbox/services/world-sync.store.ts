import { isPlatformBrowser } from '@angular/common';
import { Injectable, OnDestroy, PLATFORM_ID, inject, signal } from '@angular/core';
import {
  WORLD_SYNC_LIMITS,
  WORLD_SYNC_SOCKET_EVENTS,
  WorldAvatarAppearanceSchema,
  WorldAvatarLeftSchema,
  WorldAvatarStateSchema,
  type WorldMapId,
  WorldMoveCorrectionSchema,
  WorldPresenceSnapshotSchema,
  WorldPongSchema,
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
  attachWorldSyncSocketHandlers,
  upsertRemoteAvatarEntry,
} from './world-sync-socket.util';

export type WorldSyncStatus = 'idle' | 'connecting' | 'online' | 'offline' | 'unauthenticated';

const SEND_INTERVAL_MS = 1000 / WORLD_SYNC_LIMITS.CLIENT_SEND_RATE_HZ;
const TELEPORT_REPLY_TIMEOUT_MS = 2_000;

@Injectable()
export class WorldSyncStore implements WorldSyncPort, OnDestroy {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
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
  private latencyMs: number | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  private readonly statusSignal = signal<WorldSyncStatus>('idle');
  private readonly remoteCountSignal = signal(0);
  private readonly restoredSignal = signal(false);
  readonly status = this.statusSignal.asReadonly();
  readonly remoteCount = this.remoteCountSignal.asReadonly();
  readonly restoredPosition = this.restoredSignal.asReadonly();

  connect(mapId: WorldMapId, characterId?: string | null, lookKey?: string | null): void {
    if (!this.isBrowser || this.socket || this.connecting || this.destroyed) return;
    this.mapId = mapId;
    this.characterId = characterId ?? null;
    this.syncedLookKey = this.characterId ? (lookKey ?? null) : null;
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
    this.remoteViews.length = 0;
    for (const entry of this.remotes.values()) {
      const sample = entry.buffer.sampleInto(nowMs);
      if (sample) {
        this.remoteViews.push(
          Object.assign(entry.view, {
            position: sample.position,
            yawRad: sample.yawRad,
            locomotion: sample.locomotion,
            appearance: entry.appearance,
          }),
        );
      }
    }
    return this.remoteViews;
  }

  readNetworkMetrics(): WorldPerfNetworkMetrics {
    return {
      remotePlayers: this.remotes.size,
      messagesPerSec: this.messageWindow.count(performance.now()),
      latencyMs: this.latencyMs,
    };
  }

  consumeCorrection(): WorldVector3 | null {
    const correction = this.pendingCorrection;
    this.pendingCorrection = null;
    return correction;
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
    if (parsed.success) {
      this.pendingCorrection = parsed.data.position;
    }
  }

  handlePong(raw: unknown, nowMs = performance.now()): void {
    const parsed = WorldPongSchema.safeParse(raw);
    if (!parsed.success) return;
    const rttMs = nowMs - parsed.data.clientSentMs;
    if (rttMs >= 0 && rttMs <= 60_000) this.latencyMs = Math.round(rttMs);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.connecting = false;
    this.stopPingLoop();
    this.socket?.disconnect();
    this.socket = null;
    this.remotes.clear();
  }

  private emitPing(): void {
    if (!this.socket?.connected) return;
    this.socket.emit(WORLD_SYNC_SOCKET_EVENTS.PING, { clientSentMs: performance.now() });
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.emitPing();
    this.pingTimer = setInterval(() => this.emitPing(), WORLD_SYNC_LIMITS.PING_INTERVAL_MS);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.latencyMs = null;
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
          this.statusSignal.set('online');
          this.lastSentMs = Number.NEGATIVE_INFINITY;
          this.startPingLoop();
        },
        onDisconnect: () => {
          this.spawned = false;
          this.stopPingLoop();
          if (this.statusSignal() !== 'unauthenticated') this.statusSignal.set('offline');
          this.remotes.clear();
          this.remoteCountSignal.set(0);
        },
        onConnectError: (err, activeSocket) => {
          if (err?.message === 'UNAUTHENTICATED') {
            this.stopPingLoop();
            this.statusSignal.set('unauthenticated');
            activeSocket.disconnect();
            return;
          }
          if (this.statusSignal() === 'connecting') this.statusSignal.set('offline');
        },
        onSyncError: (activeSocket) => {
          this.stopPingLoop();
          this.statusSignal.set('unauthenticated');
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
