import { Injectable } from '@nestjs/common';

/**
 * O Neon suspende o compute após 5 min sem consultas. Abaixo dessa janela o
 * banco ainda está acordado por tráfego real, então uma sonda não o reacorda.
 */
export const DATABASE_WARM_WINDOW_MS = 4 * 60 * 1000;

export type ActivityListener = () => void;

/**
 * Registra o último tráfego real da API (requisições fora de `/health`). É a
 * única fonte de verdade para tarefas de fundo decidirem se podem tocar o
 * Postgres sem impedir o scale-to-zero.
 */
@Injectable()
export class AppActivityTracker {
  private lastActivityMs: number = Date.now();
  private readonly listeners = new Set<ActivityListener>();

  markActivity(nowMs: number = Date.now()): void {
    this.lastActivityMs = nowMs;
    for (const listener of this.listeners) {
      listener();
    }
  }

  isWarm(
    nowMs: number = Date.now(),
    windowMs: number = DATABASE_WARM_WINDOW_MS,
  ): boolean {
    return nowMs - this.lastActivityMs < windowMs;
  }

  onActivity(listener: ActivityListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
