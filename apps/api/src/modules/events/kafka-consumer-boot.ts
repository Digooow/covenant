/** Espera antes da segunda tentativa de iniciar o consumer. */
export const KAFKA_CONSUMER_BOOT_INITIAL_DELAY_MS = 1_000;
/** Teto da espera entre tentativas (a espera dobra a cada falha). */
export const KAFKA_CONSUMER_BOOT_MAX_DELAY_MS = 30_000;

export interface KafkaConsumerBootOptions {
  /** Conecta, assina o tópico e roda o consumer. Lança se o broker falhar. */
  readonly start: () => Promise<void>;
  /** Chamado a cada falha, antes de agendar a próxima tentativa. */
  readonly onFailure: (
    error: unknown,
    attempt: number,
    delayMs: number,
  ) => void;
  readonly initialDelayMs?: number;
  readonly maxDelayMs?: number;
}

/**
 * Inicia um consumer Kafka fora do boot do Nest, tentando de novo com espera
 * crescente até o broker responder. Assim um Kafka instável no boot não derruba
 * a API; depois de conectado, o próprio KafkaJS reinicia o consumer em quedas.
 */
export class KafkaConsumerBoot {
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private attempt = 0;
  private readonly initialDelayMs: number;
  private readonly maxDelayMs: number;

  constructor(private readonly options: KafkaConsumerBootOptions) {
    this.initialDelayMs =
      options.initialDelayMs ?? KAFKA_CONSUMER_BOOT_INITIAL_DELAY_MS;
    this.maxDelayMs = options.maxDelayMs ?? KAFKA_CONSUMER_BOOT_MAX_DELAY_MS;
  }

  /** Dispara a primeira tentativa sem bloquear quem chamou. */
  begin(): Promise<void> {
    return this.tryStart();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private async tryStart(): Promise<void> {
    this.timer = null;
    if (this.stopped) {
      return;
    }
    this.attempt += 1;
    try {
      await this.options.start();
    } catch (error) {
      if (this.stopped) {
        return;
      }
      const delayMs = Math.min(
        this.initialDelayMs * 2 ** (this.attempt - 1),
        this.maxDelayMs,
      );
      this.options.onFailure(error, this.attempt, delayMs);
      this.timer = setTimeout(() => void this.tryStart(), delayMs);
      this.timer.unref();
    }
  }
}
