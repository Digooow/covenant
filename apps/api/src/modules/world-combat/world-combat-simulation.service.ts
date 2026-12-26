import { randomInt, randomUUID } from 'node:crypto';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import {
  COMBAT_REALTIME,
  type CombatAttackIntent,
  type CombatDodgeIntent,
  type CombatGuardIntent,
  type WorldMapId,
  type WorldVector3,
  combatRegionCoords,
  combatRegionKey,
  formatUnknownError,
  getWorldMapLayout,
} from '@covenant/shared';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { PrismaService } from '../../infra/prisma.service';
import { createCombatPlayerRuntime } from './world-combat-creature.util';
import {
  WORLD_COMBAT_LEASE_TTL_MS,
  WorldCombatLeaseStore,
} from './world-combat-lease.store';
import {
  applyPlayerDodgeIntent,
  applyPlayerGuardIntent,
  stepPlayersTick,
} from './world-combat-player.util';
import {
  createRegionRuntime,
  findCreatureInRegions,
  stepCreatureTick,
} from './world-combat-region.util';
import { resolveAttackIntent } from './world-combat-resolution.util';
import { persistCombatOutcome } from './world-combat.repository';
import type {
  CombatActionResult,
  CombatEventEmitter,
  CombatPlayerRuntime,
  CombatRegionRuntime,
  RegisterCombatPlayerInput,
} from './world-combat.types';

const TICK_MS = Math.round(1_000 / COMBAT_REALTIME.SIMULATION_HZ);
const LEASE_RENEW_INTERVAL_MS = Math.floor(WORLD_COMBAT_LEASE_TTL_MS / 2);
const CRIT_ROLL_SCALE = 1_000_000;

@Injectable()
export class WorldCombatSimulationService implements OnModuleDestroy {
  private readonly ownerId = randomUUID();
  private readonly players = new Map<string, CombatPlayerRuntime>();
  private readonly regions = new Map<string, CombatRegionRuntime>();
  private loopTimer: NodeJS.Timeout | null = null;
  private lastTickMs = 0;
  private emitter: CombatEventEmitter | null = null;
  private critRoll: () => number = () =>
    randomInt(0, CRIT_ROLL_SCALE) / CRIT_ROLL_SCALE;

  constructor(
    private readonly leases: WorldCombatLeaseStore,
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLoggerService,
  ) {}

  setEmitter(emitter: CombatEventEmitter | null): void {
    this.emitter = emitter;
  }

  /** Gancho determinístico para testes unitários de crítico. */
  setCritRollProvider(provider: () => number): void {
    this.critRoll = provider;
  }

  onModuleDestroy(): void {
    this.stopLoop();
    for (const region of this.regions.values()) {
      void this.releaseLeaseSafe(region.regionKey);
    }
    this.regions.clear();
    this.players.clear();
  }

  isLoopRunning(): boolean {
    return this.loopTimer !== null;
  }

  getPlayer(accountId: string): CombatPlayerRuntime | undefined {
    return this.players.get(accountId);
  }

  getRegion(
    mapId: WorldMapId,
    regionKey: string,
  ): CombatRegionRuntime | undefined {
    return this.regions.get(`${mapId}:${regionKey}`);
  }

  async registerPlayer(
    input: RegisterCombatPlayerInput,
  ): Promise<CombatPlayerRuntime> {
    const nowMs = input.nowMs ?? Date.now();
    const coords = combatRegionCoords(
      getWorldMapLayout(input.mapId),
      input.position,
    );
    const player = createCombatPlayerRuntime(input);
    this.players.set(player.accountId, player);
    await this.ensureRegion(input.mapId, coords.regionX, coords.regionZ, nowMs);
    this.startLoopIfNeeded(nowMs);
    return player;
  }

  updatePlayerPosition(
    accountId: string,
    mapId: WorldMapId,
    position: WorldVector3,
    yawRad?: number,
    freeFlight = false,
  ): void {
    const player = this.players.get(accountId);
    if (!player) return;
    const coords = combatRegionCoords(getWorldMapLayout(mapId), position);
    player.mapId = mapId;
    player.regionKey = combatRegionKey(coords.regionX, coords.regionZ);
    player.position = { ...position };
    if (yawRad !== undefined) player.yawRad = yawRad;
    player.freeFlight = freeFlight;
  }

  markPlayerDisconnected(accountId: string, nowMs: number): void {
    const player = this.players.get(accountId);
    if (!player) return;
    if (player.state === 'free') {
      this.removePlayerAndFlush(player);
      return;
    }
    player.disconnectedAtMs = nowMs;
  }

  handleAttack(
    accountId: string,
    intent: CombatAttackIntent,
    nowMs: number,
  ): CombatActionResult {
    const player = this.players.get(accountId);
    const found = player
      ? findCreatureInRegions(
          this.regions.values(),
          player.mapId,
          intent.targetId,
        )
      : null;
    const region = player
      ? (this.getRegion(player.mapId, player.regionKey) ??
        found?.region ??
        null)
      : null;
    return resolveAttackIntent({
      player,
      region,
      target: found?.creature ?? null,
      intent,
      nowMs,
      critRoll: this.critRoll,
      players: this.players,
      emitter: this.emitter,
      persist: this.persistPlayer,
    });
  }

  handleGuard(
    accountId: string,
    intent: CombatGuardIntent,
    nowMs: number,
  ): CombatActionResult {
    return applyPlayerGuardIntent(
      this.players.get(accountId),
      intent,
      nowMs,
      this.emitter,
    );
  }

  handleDodge(
    accountId: string,
    intent: CombatDodgeIntent,
    nowMs: number,
  ): CombatActionResult {
    return applyPlayerDodgeIntent(
      this.players.get(accountId),
      intent,
      nowMs,
      this.emitter,
    );
  }

  /** Passo determinístico de 10 Hz (usado pelo timer e pelos testes). */
  tick(nowMs: number): void {
    const dtSec =
      this.lastTickMs > 0
        ? Math.min(1, Math.max(0, (nowMs - this.lastTickMs) / 1_000))
        : 1 / COMBAT_REALTIME.SIMULATION_HZ;
    this.lastTickMs = nowMs;
    stepPlayersTick({
      players: this.players.values(),
      regions: this.regions.values(),
      dtSec,
      nowMs,
      emitter: this.emitter,
      persist: this.persistPlayer,
      removeAndFlush: (p) => this.removePlayerAndFlush(p),
    });
    for (const region of this.regions.values()) {
      this.tickRegion(region, dtSec, nowMs);
    }
    if (this.players.size === 0) this.stopLoop();
  }

  private tickRegion(
    region: CombatRegionRuntime,
    dtSec: number,
    nowMs: number,
  ): void {
    if (nowMs - region.leaseRenewedAtMs >= LEASE_RENEW_INTERVAL_MS) {
      region.leaseRenewedAtMs = nowMs;
      void this.leases
        .renew(region.regionKey, this.ownerId, WORLD_COMBAT_LEASE_TTL_MS)
        .catch((error: unknown) => this.logError('lease_renew', error));
    }
    const ctx = {
      region,
      players: this.players,
      dtSec,
      nowMs,
      emitter: this.emitter,
      persist: this.persistPlayer,
    };
    for (const creature of region.creatures.values()) {
      stepCreatureTick(ctx, creature);
    }
  }

  private async ensureRegion(
    mapId: WorldMapId,
    regionX: number,
    regionZ: number,
    nowMs: number,
  ): Promise<CombatRegionRuntime> {
    const regionKey = combatRegionKey(regionX, regionZ);
    const cacheKey = `${mapId}:${regionKey}`;
    const existing = this.regions.get(cacheKey);
    if (existing) return existing;
    const acquired = await this.leases
      .acquire(regionKey, this.ownerId, WORLD_COMBAT_LEASE_TTL_MS)
      .catch((error: unknown) => {
        this.logError('lease_acquire', error);
        return false;
      });
    const region = createRegionRuntime(
      mapId,
      regionX,
      regionZ,
      nowMs,
      acquired,
    );
    this.regions.set(cacheKey, region);
    return region;
  }

  private removePlayerAndFlush(player: CombatPlayerRuntime): void {
    this.players.delete(player.accountId);
    if (player.dirtyVitals) this.persistPlayer(player);
    if (this.players.size === 0) this.stopLoop();
  }

  private readonly persistPlayer = (
    player: CombatPlayerRuntime,
    training?: Parameters<typeof persistCombatOutcome>[1]['training'],
  ): void => {
    player.dirtyVitals = false;
    void persistCombatOutcome(this.prisma, {
      characterId: player.characterId,
      hpCurrent: player.hpCurrent,
      staminaCurrent: player.staminaCurrent,
      training,
    }).catch((error: unknown) => this.logError('persist_outcome', error));
  };

  private async releaseLeaseSafe(regionKey: string): Promise<void> {
    try {
      await this.leases.release(regionKey, this.ownerId);
    } catch (error) {
      this.logError('lease_release', error);
    }
  }

  private startLoopIfNeeded(nowMs: number): void {
    if (this.loopTimer !== null || this.players.size === 0) return;
    this.lastTickMs = nowMs;
    this.loopTimer = setInterval(() => this.tick(Date.now()), TICK_MS);
  }

  private stopLoop(): void {
    if (this.loopTimer === null) return;
    clearInterval(this.loopTimer);
    this.loopTimer = null;
  }

  private logError(operation: string, error: unknown): void {
    this.logger.emitEvent(
      'warn',
      `WorldCombat ${operation} failed: ${formatUnknownError(error)}`,
      {
        context: WorldCombatSimulationService.name,
        errorCode: 'WORLD_COMBAT_ERROR',
      },
    );
  }
}
