export const OUTBOX_POLL_TIMING = {
  BUSY_MS: 100,
  ACTIVE_IDLE_MS: 750,
  MAX_IDLE_MS: 10 * 60 * 1000,
  IDLE_BACKOFF_FACTOR: 2,
  ACTIVITY_WINDOW_MS: 60 * 1000,
} as const;

export class OutboxPollSchedule {
  private lastActivityMs: number;
  private idleDelayMs: number = OUTBOX_POLL_TIMING.ACTIVE_IDLE_MS;

  constructor(nowMs: number) {
    this.lastActivityMs = nowMs;
  }

  markActivity(nowMs: number): void {
    this.lastActivityMs = nowMs;
    this.idleDelayMs = OUTBOX_POLL_TIMING.ACTIVE_IDLE_MS;
  }

  nextDelayMs(
    processedCount: number,
    batchSize: number,
    nowMs: number,
  ): number {
    if (processedCount >= batchSize) {
      this.idleDelayMs = OUTBOX_POLL_TIMING.ACTIVE_IDLE_MS;
      return OUTBOX_POLL_TIMING.BUSY_MS;
    }
    if (processedCount > 0 || this.isWithinActivityWindow(nowMs)) {
      this.idleDelayMs = OUTBOX_POLL_TIMING.ACTIVE_IDLE_MS;
      return OUTBOX_POLL_TIMING.ACTIVE_IDLE_MS;
    }
    this.idleDelayMs = Math.min(
      this.idleDelayMs * OUTBOX_POLL_TIMING.IDLE_BACKOFF_FACTOR,
      OUTBOX_POLL_TIMING.MAX_IDLE_MS,
    );
    return this.idleDelayMs;
  }

  private isWithinActivityWindow(nowMs: number): boolean {
    return nowMs - this.lastActivityMs < OUTBOX_POLL_TIMING.ACTIVITY_WINDOW_MS;
  }
}
