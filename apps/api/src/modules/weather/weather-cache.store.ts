import { Injectable } from '@nestjs/common';
import { WORLD_WEATHER } from '@covenant/shared';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { RedisService } from '../../infra/redis.service';

/** Valor guardado com a hora em que veio da fonte, para saber se está velho. */
export interface WeatherCacheEntry<T> {
  readonly fetchedAtMs: number;
  readonly value: T;
}

const KEY_PREFIX = 'weather:v1:';
const BUDGET_KEY_PREFIX = `${KEY_PREFIX}budget:`;
const SECONDS_PER_DAY = 86_400;
const MEMORY_MAX_ENTRIES = 4_000;
const MS_PER_SECOND = 1_000;

interface MemoryEntry {
  readonly expiresAtMs: number;
  readonly raw: string;
}

function dayStamp(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/**
 * Cache do clima (MEL-62, ceu-e-clima-real.md §4.3): Redis quando responde, memória do
 * processo quando não. Guarda até 24 h para servir dado velho sem internet. O orçamento
 * diário de peso das chamadas usa `INCRBY` + `EXPIRE` atômico.
 */
@Injectable()
export class WeatherCacheStore {
  private readonly memory = new Map<string, MemoryEntry>();
  private readonly memoryBudget = new Map<string, number>();
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(
    private readonly redis: RedisService,
    private readonly logger: StructuredLoggerService,
  ) {}

  async read<T>(key: string): Promise<WeatherCacheEntry<T> | null> {
    const fullKey = KEY_PREFIX + key;
    try {
      const fromRedis = await this.redis.getJson<WeatherCacheEntry<T>>(fullKey);
      if (fromRedis) return fromRedis;
    } catch (error) {
      this.warn('read', error);
    }
    return this.readMemory<T>(fullKey);
  }

  async write<T>(key: string, value: T, nowMs = Date.now()): Promise<void> {
    const fullKey = KEY_PREFIX + key;
    const entry: WeatherCacheEntry<T> = { fetchedAtMs: nowMs, value };
    this.writeMemory(fullKey, entry, nowMs);
    try {
      await this.redis.setJsonEx(fullKey, WORLD_WEATHER.MAX_STALE_SEC, entry);
    } catch (error) {
      this.warn('write', error);
    }
  }

  /** Gasta `weight` do orçamento do dia; falso quando passaria do teto. */
  async spendBudget(weight: number, nowMs = Date.now()): Promise<boolean> {
    const key = BUDGET_KEY_PREFIX + dayStamp(nowMs);
    const cost = Math.ceil(weight);
    let total: number;
    try {
      total = await this.redis.incrementByWithTtl(key, cost, SECONDS_PER_DAY);
    } catch (error) {
      this.warn('budget', error);
      this.pruneMemoryBudget(nowMs);
      total = (this.memoryBudget.get(key) ?? 0) + cost;
      this.memoryBudget.set(key, total);
    }
    return total <= WORLD_WEATHER.DAILY_WEIGHT_BUDGET;
  }

  /** Pedidos iguais ao mesmo tempo esperam a mesma busca. */
  async once<T>(key: string, load: () => Promise<T>): Promise<T> {
    const pending = this.inFlight.get(key);
    if (pending) return pending as Promise<T>;
    const started = load().finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, started);
    return started;
  }

  private readMemory<T>(fullKey: string): WeatherCacheEntry<T> | null {
    const entry = this.memory.get(fullKey);
    if (!entry) return null;
    if (entry.expiresAtMs <= Date.now()) {
      this.memory.delete(fullKey);
      return null;
    }
    return JSON.parse(entry.raw) as WeatherCacheEntry<T>;
  }

  private writeMemory(fullKey: string, entry: unknown, nowMs: number): void {
    this.memory.delete(fullKey);
    this.memory.set(fullKey, {
      expiresAtMs: nowMs + WORLD_WEATHER.MAX_STALE_SEC * MS_PER_SECOND,
      raw: JSON.stringify(entry),
    });
    if (this.memory.size <= MEMORY_MAX_ENTRIES) return;
    const oldest = this.memory.keys().next().value;
    if (oldest !== undefined) this.memory.delete(oldest);
  }

  private pruneMemoryBudget(nowMs: number): void {
    const oldestKeptKey =
      BUDGET_KEY_PREFIX + dayStamp(nowMs - SECONDS_PER_DAY * MS_PER_SECOND);
    for (const entryKey of this.memoryBudget.keys()) {
      if (entryKey < oldestKeptKey) {
        this.memoryBudget.delete(entryKey);
      }
    }
  }

  private warn(operation: string, error: unknown): void {
    const reason = error instanceof Error ? error.name : 'UnknownError';
    this.logger.warn(
      `Cache do clima sem Redis em ${operation} (${reason}); usando memória.`,
      WeatherCacheStore.name,
    );
  }
}
