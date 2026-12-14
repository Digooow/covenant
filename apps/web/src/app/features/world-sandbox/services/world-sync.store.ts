import { isPlatformBrowser } from '@angular/common';
import { Injectable, OnDestroy, PLATFORM_ID, inject, signal } from '@angular/core';
import {
  WORLD_SYNC_LIMITS,
  WORLD_SYNC_SOCKET_EVENTS,
  type WorldAvatarState,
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
  nearestImage,
  resolveTeleportLanding,
} from '@covenant/shared';
import type { Socket } from 'socket.io-client';
import type { WorldPerfNetworkMetrics } from '../../../core/engine-ports/world-perf.port';
import type {
  LocalAvatarFrame,
  RemoteAvatarView,
  WorldSyncPort,
} from '../../../core/engine-ports/world-sandbox.port';
import { RemoteAvatarBuffer } from './remote-avatar-interpolation';

export type WorldSyncStatus = 'idle' | 'connecting' | 'online' | 'offline' | 'unauthenticated';

const SEND_INTERVAL_MS = 1000 / WORLD_SYNC_LIMITS.CLIENT_SEND_RATE_HZ;
const TELEPORT_REPLY_TIMEOUT_MS = 2_000;

interface RemoteAvatarEntry {
  readonly username: string;
  readonly buffer: RemoteAvatarBuffer;
}

@Injectable()
export class WorldSyncStore implements WorldSyncPort, OnDestroy {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private socket: Socket | null = null;
  private mapId: WorldMapId | null = null;
  private seq = 0;
  private lastSentMs = Number.NEGATIVE_INFINITY;
  private pendingCorrection: WorldVector3 | null = null;
  private pendingTeleport: WorldVector3 | null = null;
  private teleportAwaitedUntilMs = Number.NEGATIVE_INFINITY;
  private spawned = false;
  private connecting = false;
  private destroyed = false;
  private readonly remotes = new Map<string, RemoteAvatarEntry>();
  private readonly messageTimestampsMs: number[] = [];
  private lastLatencyMs: number | null = null;

  private readonly statusSignal = signal<WorldSyncStatus>('idle');
  private readonly remoteCountSignal = signal(0);
  private readonly restoredSignal = signal(false);
  readonly status = this.statusSignal.asReadonly();
  readonly remoteCount = this.remoteCountSignal.asReadonly();
  readonly restoredPosition = this.restoredSignal.asReadonly();

  connect(mapId: WorldMapId): void {
    if (!this.isBrowser || this.socket || this.connecting || this.destroyed) return;
    this.mapId = mapId;
    this.statusSignal.set('connecting');
    void this.openSocket(mapId);
  }

  publishLocalFrame(frame: LocalAvatarFrame, nowMs: number): void {
    if (!this.socket?.connected || !this.mapId || !this.spawned) return;
    if (nowMs < this.teleportAwaitedUntilMs) return;
    if (nowMs - this.lastSentMs < SEND_INTERVAL_MS) return;
    this.lastSentMs = nowMs;
    this.seq += 1;
    this.recordNetworkMessage(nowMs);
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
    const views: RemoteAvatarView[] = [];
    for (const [accountId, entry] of this.remotes) {
      const sample = entry.buffer.sample(nowMs);
      if (sample) {
        views.push({ accountId, username: entry.username, ...sample });
      }
    }
    return views;
  }

  readNetworkMetrics(): WorldPerfNetworkMetrics {
    const nowMs = performance.now();
    this.pruneNetworkMessages(nowMs);
    return {
      remotePlayers: this.remotes.size,
      messagesPerSec: this.messageTimestampsMs.length,
      latencyMs: this.statusSignal() === 'online' ? this.lastLatencyMs : null,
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
    if (!parsed.success) return;
    this.recordNetworkMessage(nowMs);
    this.recordServerLatency(parsed.data.serverTimeMs);
    this.remotes.clear();
    for (const avatar of parsed.data.avatars) this.upsertRemote(avatar, nowMs);
    this.remoteCountSignal.set(this.remotes.size);
  }

  handleAvatarState(raw: unknown, nowMs = performance.now()): void {
    const parsed = WorldAvatarStateSchema.safeParse(raw);
    if (!parsed.success || parsed.data.mapId !== this.mapId) return;
    this.recordNetworkMessage(nowMs);
    this.recordServerLatency(parsed.data.serverTimeMs);
    this.upsertRemote(parsed.data, nowMs);
    this.remoteCountSignal.set(this.remotes.size);
  }

  handleAvatarLeft(raw: unknown): void {
    const parsed = WorldAvatarLeftSchema.safeParse(raw);
    if (!parsed.success) return;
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

  ngOnDestroy(): void {
    this.destroyed = true;
    this.connecting = false;
    this.socket?.disconnect();
    this.socket = null;
    this.remotes.clear();
  }

  private recordNetworkMessage(nowMs: number): void {
    this.messageTimestampsMs.push(nowMs);
    this.pruneNetworkMessages(nowMs);
  }

  private pruneNetworkMessages(nowMs: number): void {
    const cutoff = nowMs - 1_000;
    while (this.messageTimestampsMs.length > 0 && (this.messageTimestampsMs[0] ?? nowMs) < cutoff) {
      this.messageTimestampsMs.shift();
    }
  }

  private recordServerLatency(serverTimeMs: number): void {
    const delta = Date.now() - serverTimeMs;
    if (Number.isFinite(delta) && delta >= 0 && delta < 30_000) {
      this.lastLatencyMs = Math.round(delta);
    }
  }

  private upsertRemote(state: WorldAvatarState, nowMs: number): void {
    const entry = this.remotes.get(state.accountId) ?? {
      username: state.username,
      buffer: new RemoteAvatarBuffer(
        WORLD_SYNC_LIMITS.REMOTE_INTERPOLATION_DELAY_MS,
        (previous, next) => nearestImage(getWorldMapLayout(state.mapId), previous, next),
      ),
    };
    entry.buffer.push(state, nowMs);
    this.remotes.set(state.accountId, entry);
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
      socket.on('connect', () => {
        this.statusSignal.set('online');
        this.lastSentMs = Number.NEGATIVE_INFINITY;
        socket.emit(WORLD_SYNC_SOCKET_EVENTS.JOIN, { mapId });
      });
      socket.on('disconnect', () => {
        this.spawned = false;
        if (this.statusSignal() !== 'unauthenticated') this.statusSignal.set('offline');
        this.remotes.clear();
        this.remoteCountSignal.set(0);
      });
      socket.on('connect_error', (err: Error) => {
        if (err?.message === 'UNAUTHENTICATED') {
          this.statusSignal.set('unauthenticated');
          return;
        }
        if (this.statusSignal() === 'connecting') this.statusSignal.set('offline');
      });
      socket.on(WORLD_SYNC_SOCKET_EVENTS.SYNC_ERROR, () =>
        this.statusSignal.set('unauthenticated'),
      );
      socket.on(WORLD_SYNC_SOCKET_EVENTS.SPAWN, (raw: unknown) => this.handleSpawn(raw));
      socket.on(WORLD_SYNC_SOCKET_EVENTS.SNAPSHOT, (raw: unknown) => this.handleSnapshot(raw));
      socket.on(WORLD_SYNC_SOCKET_EVENTS.AVATAR_STATE, (raw: unknown) =>
        this.handleAvatarState(raw),
      );
      socket.on(WORLD_SYNC_SOCKET_EVENTS.AVATAR_LEFT, (raw: unknown) => this.handleAvatarLeft(raw));
      socket.on(WORLD_SYNC_SOCKET_EVENTS.MOVE_CORRECTED, (raw: unknown) =>
        this.handleCorrection(raw),
      );
      socket.on(WORLD_SYNC_SOCKET_EVENTS.TELEPORTED, (raw: unknown) => this.handleTeleported(raw));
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
