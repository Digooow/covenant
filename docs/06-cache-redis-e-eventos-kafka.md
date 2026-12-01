# 06 — Cache com Redis e Mensageria com Apache Kafka / Redpanda — Covenant Engine

## 1. Papel Estratégico do Redis

O **Redis 7** atua como camada em memória de baixíssima latência (`< 5ms`) complementar ao PostgreSQL para sessões BFF, segurança, orçamentos de IA e eventos recentes:

| Domínio | Padrão & Estrutura de Chave | Estrutura Redis | TTL / Retenção |
| :--- | :--- | :--- | :--- |
| **Sessões Opacas BFF (`SessionService`)** | `sess:{sid}`, `account_sessions:{accountId}` | String / Set | Conforme expiração da sessão (`900s` access / rotação refresh) |
| **Códigos OTP & Lockouts (`OtpService`)** | `otp:*`, `login_fail:*`, `otp_attempts:*` | String + Lua `INCR` + `EXPIRE` | Janela curta (`300s`–`900s`) |
| **Consumo Atômico OAuth/WebAuthn** | Desafios PKCE & FIDO2 (`consumeString`/`consumeJson` via `GETDEL`) | String | `300s` uso único atômico |
| **Rate Limiting (`RedisThrottlerStorage`)** | `rl:hits:*`, `rl:block:*` | Script Lua atômico (`INCR` + `PEXPIRE`) | `60s` janela deslizante |
| **Orçamento Diário IA (`Onda 5` EDoS)** | `covenant:ai:budget:{accountId}:{YYYY-MM-DD}` | Contador Lua (`incrementByWithTtl`) | `86400s` (`24h`) |
| **Idempotência Kafka** | `idemp:{consumerGroup}:{eventId}` | `SET ... NX EX 86400` (com rollback no `catch`) | `24h` |
| **Presença / Combate (Roadmap `MEL-14`)** | `world:presence:{mapId}`, `combat:room:{matchId}` | Hash / Sorted Set | `45s` por heartbeat |

---

## 2. Arquitetura Orientada a Eventos com Apache Kafka / Redpanda

Usamos **Redpanda** (engine compatível com o protocolo **Apache Kafka**, sem JVM/Zookeeper e com Console Web integrado) para desacoplar fluxos assíncronos por **Transactional Outbox**:

```mermaid
sequenceDiagram
  participant API as "covenant-api Service"
  participant PG as "PostgreSQL (Prisma)"
  participant Relay as "Outbox Relay Worker"
  participant Kafka as "Redpanda / Kafka"
  participant Consumer as "Kafka Consumer Group"
  participant WS as "WorldGateway (/ws/world)"

  API->>PG: "BEGIN TRANSACTION"
  API->>PG: "Grava Account / Character / OutboxEvent (PENDING)"
  API->>PG: "COMMIT"

  loop "Polling com índice parcial WHERE status='PENDING'"
    Relay->>PG: "WITH claimed AS (... FOR UPDATE SKIP LOCKED)<br/>UPDATE processedAt = NOW() RETURNING (lote 25, lease 60s)"
    Relay->>Kafka: "Publica evento com eventId e traceparent"
    Relay->>PG: "UPDATE OutboxEvent SET status='PUBLISHED' (ou libera lease)"
  end

  Kafka-->>Consumer: "Entrega at-least-once"
  Consumer->>Consumer: "Checa Idempotência por eventId (rollback lock no catch)"
  Consumer->>WS: "Emite evento no Ticker Global"
```

---

## 3. Catálogo Oficial de Tópicos Kafka (`@covenant/shared`)

| Tópico | Chave de Partição | Produtor | Consumidores | Propósito |
| :--- | :--- | :--- | :--- | :--- |
| **`covenant.world.events.v1`** | `accountId` | `AuthModule`, `CharactersModule` | `WorldEventsConsumerService` + `WorldGateway` | Eventos globais do mundo enviados ao ticker `/ws/world` |
| **`covenant.notifications.email.v1`** | `accountId` | `AuthOutboxPublisherService` | `EmailNotificationsConsumerService` | Envio assíncrono de OTP/alertas cifrados com **AES-256-GCM** obrigatório |
| **`covenant.character.events.v1`** | `characterId` | `CharactersModule` | Workers futuros (`MEL-14`) | Evolução, prática de skills e transações de bazar |
| **`covenant.combat.results.v1`** | `matchId` | Futuro `CombatModule` | Ranking & Telemetria (`MEL-14`) | Resultados e ranking autoritativo de encontros/combate |
| **`covenant.dlq.v1`** | Original | Consumers em falha | Alerta & Inspeção | **DLQ unificada**: isola eventos falhos após retentativas preservando headers e `trace_id` |

---

## 4. Resiliência e Evidências Ativas

- **Atomic Lease (`OutboxEventRepository`):** `UPDATE ... RETURNING` evita processamento duplicado entre réplicas concorrentes.
- **Consumidores Idempotentes (`BaseIdempotentKafkaConsumer`):** spans `kafka.consume`, métricas `messaging.kafka.consumed` / `messaging.kafka.consume.duration`, backoff exponencial com jitter e liberação garantida da trava de idempotência no `catch`.
- **Suíte de Caos & Integração:** [`events-chaos.spec.ts`](../apps/api/src/modules/events/events-chaos.spec.ts) e [`app.integration-spec.ts`](../apps/api/test/app.integration-spec.ts) validam o pipeline ponta a ponta contra PostgreSQL 16, Redis 7 e Redpanda/Kafka reais.
