import type { RedisService } from '../../infra/redis.service';

const PROCESS_ATTEMPTS_TTL_SEC = 3600;
const MAX_LOCAL_ATTEMPT_ENTRIES = 1_000;

/**
 * Conta as falhas de `processEvent` por evento. O contador vive no Redis
 * (compartilhado entre réplicas); com o Redis fora, cai para um mapa local
 * limitado, descartando a entrada mais antiga quando enche.
 */
export class KafkaFailedAttemptsCounter {
  private readonly localAttempts = new Map<string, number>();

  async increment(
    redis: RedisService,
    attemptKey: string,
    onFallback: (error: unknown) => void,
  ): Promise<number> {
    try {
      const count = await redis.incrementCounterWithTtl(
        attemptKey,
        PROCESS_ATTEMPTS_TTL_SEC,
      );
      this.localAttempts.delete(attemptKey);
      return count;
    } catch (error) {
      onFallback(error);
      return this.incrementLocal(attemptKey);
    }
  }

  forget(attemptKey: string): void {
    this.localAttempts.delete(attemptKey);
  }

  private incrementLocal(attemptKey: string): number {
    const next = (this.localAttempts.get(attemptKey) ?? 0) + 1;
    this.localAttempts.delete(attemptKey);
    if (this.localAttempts.size >= MAX_LOCAL_ATTEMPT_ENTRIES) {
      const oldest = this.localAttempts.keys().next().value;
      if (oldest !== undefined) this.localAttempts.delete(oldest);
    }
    this.localAttempts.set(attemptKey, next);
    return next;
  }
}
