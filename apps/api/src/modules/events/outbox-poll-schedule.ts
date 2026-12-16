export const OUTBOX_POLL_TIMING = {
  BUSY_MS: 100,
  ACTIVE_IDLE_MS: 750,
  /**
   * Teto do recuo ocioso. Acima dele o relay dorme até o próximo tráfego real:
   * cada evento nasce de uma requisição HTTP (que acorda o relay), e o recuo até
   * aqui (~6 min de buscas vazias) já cobre o maior `nextRetryAt` (60 s) e o
   * lease (60 s). Consultar a cada 10 min mantinha o Neon acordado metade do mês.
   */
  DORMANT_AFTER_IDLE_MS: 5 * 60 * 1000,
  IDLE_BACKOFF_FACTOR: 2,
  ACTIVITY_WINDOW_MS: 60 * 1000,
} as const;

/** `null` significa repouso: nenhuma consulta até `markActivity`. */
export type OutboxPollDelay = number | null;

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
  ): OutboxPollDelay {
    if (processedCount >= batchSize) {
      this.idleDelayMs = OUTBOX_POLL_TIMING.ACTIVE_IDLE_MS;
      return OUTBOX_POLL_TIMING.BUSY_MS;
    }
    if (processedCount > 0 || this.isWithinActivityWindow(nowMs)) {
      this.idleDelayMs = OUTBOX_POLL_TIMING.ACTIVE_IDLE_MS;
      return OUTBOX_POLL_TIMING.ACTIVE_IDLE_MS;
    }
    const backedOffMs =
      this.idleDelayMs * OUTBOX_POLL_TIMING.IDLE_BACKOFF_FACTOR;
    if (backedOffMs > OUTBOX_POLL_TIMING.DORMANT_AFTER_IDLE_MS) {
      return null;
    }
    this.idleDelayMs = backedOffMs;
    return backedOffMs;
  }

  private isWithinActivityWindow(nowMs: number): boolean {
    return nowMs - this.lastActivityMs < OUTBOX_POLL_TIMING.ACTIVITY_WINDOW_MS;
  }
}
