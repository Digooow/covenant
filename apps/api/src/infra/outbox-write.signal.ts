import { Injectable } from '@nestjs/common';

export type OutboxWriteListener = () => void;

/**
 * Avisa o relay do outbox que uma linha nova foi gravada. Só quem grava em
 * `outboxEvent` chama `notify`, então uma requisição qualquer (clima, 404,
 * robô) não acorda o relay nem o Postgres (Neon) por ~6 min de buscas vazias.
 * Pode avisar antes do commit: a janela ativa do relay pega a linha depois.
 */
@Injectable()
export class OutboxWriteSignal {
  private readonly listeners = new Set<OutboxWriteListener>();

  notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  onWrite(listener: OutboxWriteListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
