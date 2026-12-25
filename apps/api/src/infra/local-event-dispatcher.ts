/** Recebe a mensagem já serializada, como chegaria de um broker Kafka. */
export type LocalEventHandler = (rawValue: string) => Promise<unknown>;

/**
 * Entrega de eventos dentro do próprio processo, usada quando
 * `KAFKA_ENABLED=false`: o relay do outbox chama direto o consumidor do
 * tópico, sem broker no meio. A durabilidade continua no outbox do Postgres;
 * um erro do consumidor volta para o relay, que tenta de novo.
 */
export class LocalEventDispatcher {
  private readonly handlers = new Map<string, LocalEventHandler>();

  /** Um consumidor por tópico, como um consumer group no Kafka. */
  register(topic: string, handler: LocalEventHandler): void {
    if (this.handlers.has(topic)) {
      throw new Error(`Consumidor local já registrado para ${topic}`);
    }
    this.handlers.set(topic, handler);
  }

  hasHandler(topic: string): boolean {
    return this.handlers.has(topic);
  }

  /** Lança se não houver consumidor, para o outbox guardar e tentar de novo. */
  async dispatch(topic: string, rawValue: string): Promise<void> {
    const handler = this.handlers.get(topic);
    if (!handler) {
      throw new Error(`Nenhum consumidor local registrado para ${topic}`);
    }
    await handler(rawValue);
  }
}
