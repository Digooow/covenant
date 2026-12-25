# 06 — Cache com Redis e Mensageria com Apache Kafka / Redpanda — Covenant Engine

## 1. Papel Estratégico do Redis

O **Redis 7** atua como camada em memória de baixíssima latência (`< 5ms`) complementar ao PostgreSQL para sessões BFF, segurança, orçamentos de IA e eventos recentes:

| Domínio | Padrão & Estrutura de Chave | Estrutura Redis | TTL / Retenção |
| :--- | :--- | :--- | :--- |
| **Sessões Opacas BFF (`SessionService`)** | `sess:{sidHash}`, `account_sessions:{accountId}` | String / Set | Conforme expiração da sessão (`900s` access / rotação refresh) |
| **Códigos OTP & Lockouts (`OtpService`)** | `otp:*`, `login_fail:*`, `otp_attempts:*`, `mfa_fail:*` | String + Lua `INCR` + `EXPIRE` | `600s` no OTP (padrão de `OTP_TTL_SEC`) e `300s` nos lockouts |
| **Consumo Atômico OAuth/WebAuthn** | Desafios PKCE & FIDO2 (`consumeString`/`consumeJson` via `GETDEL`) | String | `300s` (state OAuth) / `120s` (desafio WebAuthn), uso único atômico |
| **Rate Limiting (`RedisThrottlerStorage`)** | `rl:hits:*`, `rl:block:*` | Script Lua atômico (`INCR` + `PEXPIRE`) | `60s` janela fixa (`120` requisições) |
| **Orçamento Diário IA (`Onda 5` EDoS + `MEL-30`)** | `ai:devkit:budget:{accountId}:{YYYY-MM-DD}` | Scripts Lua atômicos (`reserveDailyBudget` pré-LLM com teto estrito + `settleDailyBudget` para liquidação/estorno no `finally`) | `86400s` (`24h`) |
| **Idempotência Kafka** | `idemp:{consumerGroup}:{eventId}` | `SET ... NX EX 86400` (com rollback no `catch`) | `24h` |
| **Presença de Avatares (`WorldPresenceStore`)** | `world:presence:{mapId}` (accountId -> estado JSON) + `world:presence:{mapId}:seen` (heartbeat ms) | Hash + Sorted Set via Lua atômico (upsert, snapshot com poda, remoção); hash tag `{mapId}` mantém o mesmo slot no Upstash/Cluster | `45s` por heartbeat, escrita coalescida a cada `500ms` |
| **Última Posição no Mundo (`WorldLastPositionStore`)** | `world:last-position:{mapId}:{accountId}` (JSON `{x,y,z}`) | `SET ... EX` com TTL de `30` dias, gravado a cada `5s` de movimento e na saída do mapa; validado por `WorldVector3Schema` na leitura | Faz o jogador voltar ao ponto onde parou; posição fora da área ou abaixo do terreno cai no ponto de spawn |
| **Fila de criação (`CraftPendingStore`, `MEL-46` + `MEL-74`)** | `craft:pending:{characterId}` (envelope JSON `{ accountId, state }` com `CraftPendingState`: personagem, receita, quantidade, início e fim em ms) | `SET ... NX EX` no `craft:start` (uma fila por personagem), consumo condicional atômico via `CLAIM_READY_CRAFT_LUA_SCRIPT` no `craft:collect` (valida `accountId`, `characterId` e `nowMs >= endsAtMs` antes do `DEL`), `CANCEL_CRAFT_LUA_SCRIPT` no `craft:cancel` e restauração em `try/catch` (`restoreSafely`) em erros transitórios/conflitos | Até o fim da fila mais `10` min; chaves de todos os personagens da conta incluídas na limpeza LGPD |
| **Clima real do céu (`WeatherCacheStore`, `MEL-62`)** | `weather:v1:{célula}`, `weather:v1:global:{célula}`, `weather:v1:alerts:nws` (JSON `{fetchedAtMs, value}`) + `weather:v1:budget:{YYYY-MM-DD}` | String JSON `SET ... EX` + Lua `INCRBY` + `EXPIRE` no orçamento | `24h` (fresco por `15min` na célula, `60min` na grade global, `5min` nos alertas; depois servido como `stale`); orçamento zera por dia UTC |
| **Combate em tempo real (Roadmap `MEL-43`)** | Definido no [GDD do combate](design-de-jogo/combate-em-tempo-real.md) (estado de criaturas e vitais por região do mapa) | Hash | Curto, renovado pelo laço de simulação |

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

### 2.1. Modo sem broker (`KAFKA_ENABLED=false`, produção desde 2026-12-25)

A Aiven encerra o Kafka grátis em 16/01/2027 (o plano pago começa em `US$ 35/mês`), e o tráfego do Covenant é só OTP por e-mail e avisos do ticker. Por isso a produção roda sem broker:

- `KafkaService` não cria cliente KafkaJS; `publish` entrega a mensagem serializada ao consumidor registrado no tópico pelo `LocalEventDispatcher` (um consumidor por tópico).
- `BaseIdempotentKafkaConsumer` registra o próprio `handleRawMessage` em vez de abrir um consumer group, então idempotência (`SET NX` no Redis), contagem de falhas e DLQ continuam iguais.
- Um erro do consumidor volta ao `OutboxRelayService`, que grava a falha e tenta de novo (até `5` vezes); tópico sem consumidor também falha e fica no outbox.
- A DLQ vira log de erro (`KAFKA_LOCAL_DLQ`, só tópico e motivo) e continua contando em `messaging_kafka_published_total{dlq="true"}`.
- `/health/ready` mostra o Kafka como `up` com `detail: "disabled: in-process delivery"`, e a aba Kafka do `/admin` aparece como indisponível.
- Limite: só a réplica que roda o relay avisa os seus sockets. Com `2+` réplicas da API, o ticker precisa de fan-out pelo Redis (adapter do Socket.IO, `WS_REDIS_ADAPTER`) ou de um broker de novo.

O local (`npm run local`, Redpanda) e o CI continuam com `KAFKA_ENABLED=true`. Para religar na produção: `KAFKA_ENABLED=true` (variável de repositório lida pelo `deploy.yml`) e as `KAFKA_*` de um broker gerenciado; o Confluent Cloud Basic aceita `KAFKA_SSL=true`, `KAFKA_SASL_MECHANISM=plain` e `KAFKA_REPLICATION_FACTOR=3` sem mudar código.

---

## 3. Catálogo Oficial de Tópicos Kafka (`@covenant/shared`)

| Tópico | Chave de Partição | Produtor | Consumidores | Propósito |
| :--- | :--- | :--- | :--- | :--- |
| **`covenant.world.events.v1`** | `accountId` | `AuthModule` (`account.registered`), `BooksModule` (`book.published`) | `WorldEventsConsumerService` + `WorldGateway` | Eventos globais do mundo enviados ao ticker `/ws/world` |
| **`covenant.notifications.email.v1`** | `accountId` | `AuthOutboxPublisher` | `EmailNotificationsConsumerService` | Envio assíncrono de OTP/alertas cifrados com **AES-256-GCM** obrigatório |
| **`covenant.character.events.v1`** | `characterId` | Futuro (hoje só declarado em `KAFKA_TOPICS`, sem produtor) | Workers futuros (`MEL-14`) | Evolução, prática de skills e transações de bazar |
| **`covenant.combat.results.v1`** | `matchId` | Futuro `CombatModule` | Ranking & Telemetria (`MEL-14`) | Resultados e ranking autoritativo de encontros/combate |
| **`covenant.dlq.v1`** | Original | Consumers em falha | Alerta & Inspeção | **DLQ unificada**: isola eventos falhos após retentativas preservando headers e `trace_id` |

---

## 4. Resiliência e Evidências Ativas

- **Polling adaptativo com repouso (`OutboxPollSchedule`, `MEL-42`):** 100 ms com lote cheio, 750 ms enquanto houver tráfego HTTP (janela de 60 s) e recuo exponencial sem tráfego; quando o próximo intervalo passaria de 5 min (~6 min de buscas vazias, o que já cobre o maior `nextRetryAt` de 60 s e o lease de 60 s), o relay **para de consultar** até o próximo tráfego real. Cada evento nasce de uma requisição HTTP, então nada fica preso. O [`ApiActivityMiddleware`](../apps/api/src/common/middleware/api-activity.middleware.ts) marca o [`AppActivityTracker`](../apps/api/src/infra/app-activity.tracker.ts) em toda requisição fora de `/health`, e o relay, inscrito no rastreador, acorda na hora.
- **Atomic Lease (`OutboxEventRepository`):** `UPDATE ... RETURNING` evita processamento duplicado entre réplicas concorrentes.
- **Consumidores Idempotentes (`BaseIdempotentKafkaConsumer`):** spans `kafka.consume`, métricas `messaging.kafka.consumed` / `messaging.kafka.consume.duration`, backoff exponencial com jitter e liberação garantida da trava de idempotência no `catch`.
- **Suíte de Caos & Integração:** [`events-chaos.spec.ts`](../apps/api/src/modules/events/events-chaos.spec.ts) e [`app.integration-spec.ts`](../apps/api/test/app.integration-spec.ts) validam o pipeline ponta a ponta contra PostgreSQL 16, Redis 7 e Redpanda/Kafka reais.

---

## 5. Sincronização de Avatares em Tempo Real (`/ws/world-sync`)

- **Handshake autenticado:** o `WorldSyncGateway` exige origem permitida (`CORS_ORIGINS`, anti Cross-Site WebSocket Hijacking) e cookie de sessão BFF em estado `AUTHENTICATED` já no middleware `afterInit` (`server.use`), rejeitando anônimos com `connect_error` (`UNAUTHENTICATED`), aplicando cotas por IP (`10`) e globais (`1000`) e preservando a presença no Redis enquanto outra aba da mesma conta permanecer conectada no mesmo mapa (`world:avatar-left` só dispara na saída da última aba).
- **Fluxo:** `world:join { mapId }` -> sala `map:{mapId}` + gravação imediata de presença no Redis e anúncio inicial `world:avatar-state` aos pares + `world:spawn { mapId, position, restored }` (última posição salva ou ponto da praça central espalhado por conta via `spawnPointFor`) + `world:snapshot` (lido do Redis) -> cliente envia `world:move` a `10 Hz` -> servidor valida com `resolveAuthoritativeMove` (sequência, limites do mundo, volta nas bordas do mapa com `wrapPosition` e distância pela emenda com `wrappedPlanarDelta` em `world-map-layout.ts`, distância máxima por janela, âncora iniciada no spawn para o primeiro passo não teleportar) -> retransmite `world:avatar-state` para a sala e devolve `world:move-corrected` quando reprojeta um passo inválido -> `world:avatar-left` ao desconectar (coberto por [`world-sync.e2e-spec.ts`](../apps/api/test/world-sync.e2e-spec.ts) e [`covenant-journey.e2e.ts`](../apps/web/e2e/covenant-journey.e2e.ts)).
- **Teleporte do criador (`MEL-34`, parcial):** `world:teleport { mapId, seq, target: { x, z } }` (Zod `.strict()`) só é aceito para sessões com papel `ADMIN` (`canTeleportInWorld` em `@covenant/shared`); o servidor calcula o pouso no chão com `resolveTeleportLanding` (posição dobrada para dentro do mundo e altura de `sampleSurfaceHeight`), move a âncora autoritativa com `seq` acima do último passo do cliente (passos antigos em trânsito viram `stale`), grava presença e última posição na hora, retransmite `world:avatar-state` à sala e responde `world:teleported { mapId, seq, position }`. Jogadores comuns seguem presos a `resolveAuthoritativeMove`; os clientes remotos reiniciam a interpolação quando um avatar salta mais de `TELEPORT_SNAP_DISTANCE_M` (`50 m`).
- **Criação no servidor (`MEL-46` + `MEL-74`):** o `CraftingGateway` usa o mesmo namespace e o mesmo handshake. `craft:start { characterId, recipeId, times }` responde `craft:started { recipeId, times, startedAtMs, endsAtMs }`; `craft:collect { characterId }` responde `craft:done { recipeId, outputs[], skillGains[], inventoryVersion }`; `craft:cancel { characterId }` responde `craft:cancelled { cancelled }`; falhas (inclusive sessão ausente, payload inválido, rate limit e exceções de infra) vão em `craft:error { code, message }` (códigos em `CRAFT_ERROR_CODES` do `@covenant/shared`, incluindo `invalid_request`, `rate_limited`, `unauthenticated` e `unavailable`). O alcance das estações da praça usa a posição autoritativa da própria conexão; fogueira e bancada simples são portáteis.
- **Custos Upstash:** só o upsert coalescido (`2` comandos/s por jogador ativo), a última posição (`1` gravação a cada `5s` de movimento) e um snapshot por entrada no mapa tocam o Redis; o *fan-out* de posições é feito pelo Socket.IO.
- **Várias réplicas (`MEL-18` / `MEL-66`):** `useWebSocketAdapter` em [`redis-io.adapter.ts`](../apps/api/src/infra/redis-io.adapter.ts) sempre instala um adaptador com a política de CORS injetada via `ConfigService` ([`ConfiguredIoAdapter`](../apps/api/src/infra/configured-io.adapter.ts) + [`WEBSOCKET_EDGE_POLICY`](../apps/api/src/modules/world/websocket-edge-policy.ts), sem `process.env` nos gateways). Com `WS_REDIS_ADAPTER=true`, o `RedisIoAdapter` (que estende `ConfiguredIoAdapter`) liga o `@socket.io/redis-adapter` com um par pub/sub dedicado, e o `emit` para `map:{mapId}` chega aos jogadores de todas as réplicas. Vem desligado (`false`) porque, com uma réplica só, ele não muda nada e cada broadcast viraria um `PUBLISH` no Upstash, além de manter uma conexão de subscriber sempre aberta. As cotas de conexão (`10` por IP, `1000` no total) continuam por réplica.
