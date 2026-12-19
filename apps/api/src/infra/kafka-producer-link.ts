import type { Producer, ProducerRecord } from 'kafkajs';

/**
 * Guarda o estado de conexão do producer KafkaJS.
 *
 * Uma queda do broker (evento `DISCONNECT` ou falha de envio) volta o estado
 * para desconectado, e o próximo envio reconecta. Antes, a flag ficava `true`
 * para sempre depois da primeira conexão e o producer nunca se recuperava.
 * Chamadas simultâneas compartilham a mesma tentativa de conexão.
 */
export class KafkaProducerLink {
  private connected = false;
  private connecting: Promise<void> | null = null;

  constructor(private readonly producer: Producer) {
    producer.on(producer.events.DISCONNECT, () => {
      this.connected = false;
    });
  }

  get isConnected(): boolean {
    return this.connected;
  }

  ensureConnected(): Promise<void> {
    if (this.connected) {
      return Promise.resolve();
    }
    this.connecting ??= this.producer
      .connect()
      .then(() => {
        this.connected = true;
      })
      .finally(() => {
        this.connecting = null;
      });
    return this.connecting;
  }

  async send(record: ProducerRecord): Promise<void> {
    await this.ensureConnected();
    try {
      await this.producer.send(record);
    } catch (error) {
      // Força um `connect()` no próximo envio: o KafkaJS não reabre sozinho um
      // producer que perdeu a conexão com o cluster.
      this.connected = false;
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    await this.connecting?.catch(() => undefined);
    if (!this.connected) {
      return;
    }
    this.connected = false;
    await this.producer.disconnect().catch(() => undefined);
  }
}
