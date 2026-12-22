/** Janela do limite de `world:join` por socket. */
export const WORLD_JOIN_RATE_WINDOW_MS = 10_000;
/** Joins aceitos por socket dentro da janela; cada um toca Redis, Postgres e snapshot. */
export const MAX_WORLD_JOINS_PER_WINDOW = 5;

interface JoinWindow {
  startMs: number;
  count: number;
}

/**
 * Janela fixa de `world:join` por socket. Fica em memória porque o socket vive
 * numa réplica só; `release` no disconnect evita crescer sem limite.
 */
export class WorldJoinRateLimiter {
  private readonly windows = new Map<string, JoinWindow>();

  constructor(
    private readonly maxJoins = MAX_WORLD_JOINS_PER_WINDOW,
    private readonly windowMs = WORLD_JOIN_RATE_WINDOW_MS,
  ) {}

  /** `true` quando o join cabe no orçamento da janela atual. */
  tryConsume(key: string, nowMs: number): boolean {
    const current = this.windows.get(key);
    if (!current || nowMs - current.startMs >= this.windowMs) {
      this.windows.set(key, { startMs: nowMs, count: 1 });
      return true;
    }
    if (current.count >= this.maxJoins) {
      return false;
    }
    current.count += 1;
    return true;
  }

  release(key: string): void {
    this.windows.delete(key);
  }
}

/**
 * Roda tarefas da mesma chave uma depois da outra. O erro de cada tarefa volta
 * para quem a chamou; a cadeia guarda só a versão já resolvida para não travar
 * a próxima tarefa.
 */
export class SerializedTaskQueue {
  private readonly chains = new Map<string, Promise<void>>();

  async run(key: string, task: () => Promise<void>): Promise<void> {
    const previous = this.chains.get(key) ?? Promise.resolve();
    const current = previous.then(task);
    const settled = current.then(
      () => undefined,
      () => undefined,
    );
    this.chains.set(key, settled);
    try {
      await current;
    } finally {
      if (this.chains.get(key) === settled) {
        this.chains.delete(key);
      }
    }
  }
}
