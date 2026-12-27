# 05 — Banco de Dados PostgreSQL e Prisma ORM — Covenant Engine

## 1. Papel do PostgreSQL na Arquitetura

O **PostgreSQL 16 (`pgvector/pgvector:pg16`)** é a fonte de verdade transacional (**ACID**) do **Covenant Engine** para contas (`Account`), sessões de refresh token, MFA (`MfaBackupCode`), vínculos OAuth (`AccountOAuthAccount`), WebAuthn Passkeys (`AccountPasskey`), eventos confiáveis (`OutboxEvent`), auditoria imutável (`AuditLog`), personagens (*classless*) (`Character` e `CharacterAttribute`), livros/crônicas (`Book`) e threads/base RAG do Devkit IA (`DevkitAgentThread` e `DevkitKnowledgeChunk`).

```mermaid
erDiagram
  ACCOUNT ||--o{ REFRESH_TOKEN : "possui sessoes"
  ACCOUNT ||--o{ MFA_BACKUP_CODE : "codigos MFA"
  ACCOUNT ||--o{ ACCOUNT_OAUTH_ACCOUNT : "vinculos OAuth"
  ACCOUNT ||--o{ ACCOUNT_PASSKEY : "passkeys FIDO2"
  ACCOUNT ||--o{ CHARACTER : "cria ate 5 personagens"
  CHARACTER ||--|| CHARACTER_ATTRIBUTE : "7 atributos base"
  ACCOUNT ||--o{ BOOK : "escreve rascunhos e publica"
  CHARACTER |o--o{ BOOK : "assina obra"
  ACCOUNT ||--o{ DEVKIT_AGENT_THREAD : "threads LangGraph"
```

---

## 2. Schema Oficial ([`schema.prisma`](../apps/api/prisma/schema.prisma))

- **Versão instalada:** Prisma `6.19.3` (`14` modelos e `7` enums: `OutboxStatus`, `AccountRole`, `CharacterPresenceMode`, `BookStatus`, `BookModerationStatus`, `DevkitThreadStatus`, `InventoryContainer`). A migração [`20261220000000_inventory_and_character_skills`](../apps/api/prisma/migrations/20261220000000_inventory_and_character_skills/migration.sql) (`MEL-46`) cria `CharacterSkill` (posto e XP por skill, chave `characterId + skillId`) e `InventoryItem` (item, quantidade, qualidade, durabilidade, espaço e contêiner `BACKPACK`/`PLAZA_CHEST`, único por `characterId + container + slotIndex`) e acrescenta em `Character` a marca `starterKitGrantedAt` e o contador `inventoryVersion`. O kit inicial vira inventário real na primeira leitura, com a marca gravada por `updateMany ... where starterKitGrantedAt is null` na mesma transação dos itens, para duas leituras simultâneas não duplicarem nada.
- **Migrações versionadas (`10`):**
  1. [`20261201000000_init_covenant_schema/migration.sql`](../apps/api/prisma/migrations/20261201000000_init_covenant_schema/migration.sql) (schema inicial + `AuditLog` append-only + índice parcial Outbox + `pgvector` HNSW e GIN FTS).
  2. [`20261205120000_add_player_books/migration.sql`](../apps/api/prisma/migrations/20261205120000_add_player_books/migration.sql) (tabela `Book`, enum `BookStatus` e constraints `CHECK` de assinatura/publicação).
  3. [`20261214000000_audit_indexes_and_outbox_backoff/migration.sql`](../apps/api/prisma/migrations/20261214000000_audit_indexes_and_outbox_backoff/migration.sql) (coluna `nextRetryAt` do backoff do Outbox + índices `Account(createdAt DESC)`, `RefreshToken(familyId)` e `AuditLog(createdAt DESC)`).
  4. [`20261217000000_oauth_unique_and_purge_indexes/migration.sql`](../apps/api/prisma/migrations/20261217000000_oauth_unique_and_purge_indexes/migration.sql) (`@@unique([accountId, provider])` e índices de expurgo).
  5. [`20261220000000_inventory_and_character_skills/migration.sql`](../apps/api/prisma/migrations/20261220000000_inventory_and_character_skills/migration.sql) (`CharacterSkill`, `InventoryItem`, `InventoryContainer` e kit inicial atômico — `MEL-46`).
  6. [`20261220200000_add_devkit_thread_claim/migration.sql`](../apps/api/prisma/migrations/20261220200000_add_devkit_thread_claim/migration.sql) (`claimToken` e `claimExpiresAt` para fencing no `DevkitAgentThread` — `MEL-51`).
  7. [`20261221000000_mel54_schema_constraints_and_indexes/migration.sql`](../apps/api/prisma/migrations/20261221000000_mel54_schema_constraints_and_indexes/migration.sql) (`CHECK`/`UNIQUE` em `InventoryItem`, índice composto em `OutboxEvent` e remoção de índice redundante em `DevkitKnowledgeChunk` — `MEL-54`).
  8. [`20261222000000_account_username_trgm_index/migration.sql`](../apps/api/prisma/migrations/20261222000000_account_username_trgm_index/migration.sql) (`pg_trgm` + `Account_username_trgm_idx` para busca por substring — `MEL-53`).
  9. [`20261222000100_langgraph_checkpointer_tables/migration.sql`](../apps/api/prisma/migrations/20261222000100_langgraph_checkpointer_tables/migration.sql) (tabelas explícitas do `PostgresSaver` — `MEL-54`).
  10. [`20261223000000_server_owned_books_and_moderation/migration.sql`](../apps/api/prisma/migrations/20261223000000_server_owned_books_and_moderation/migration.sql) (`BookModerationStatus`, `authorAccountId` nullable + `ON DELETE SET NULL` e moderação de livros do servidor — `MEL-54`).
  11. [`20261227230000_world_object_changes/migration.sql`](../apps/api/prisma/migrations/20261227230000_world_object_changes/migration.sql) (tabela `WorldObjectChange` dos objetos fixos do mundo).

### 2.1. Tabelas Principais

| Modelo | Responsabilidade | Índices & Invariantes Críticos |
| :--- | :--- | :--- |
| **`Account`** | Identidade IAM e role (`PLAYER`, `MODERATOR`, `ADMIN`); as 4 colunas da era 2D (`avatarConfig`, `lastMapId`, `lastX`, `lastY`) não têm mais uso em `src/` e aguardam remoção (`MEL-67`/`MEL-79`) | `username` e `email` únicos; cookies opacos em Redis (`SESSION_REPOSITORY`) |
| **`RefreshToken`** | Rotação de refresh token por `familyId` | `tokenHash` único; `@@index([accountId, revokedAt, expiresAt])`, `@@index([expiresAt])` e `@@index([revokedAt])` (expurgo diário) |
| **`MfaBackupCode`** | Códigos reserva HMAC de recuperação TOTP | `@@index([accountId, usedAt])` |
| **`AccountOAuthAccount`** | Vínculo Google OAuth2 / OIDC | `@@unique([provider, providerAccountId])`, `@@unique([accountId, provider])` (um vínculo por provedor em cada conta) |
| **`AccountPasskey`** | Credenciais WebAuthn FIDO2 | `credentialId` único, `@@index([accountId])` |
| **`OutboxEvent`** | Fila transacional outbox para Kafka/Redpanda | Índice parcial `"idx_outbox_pending"` em `("createdAt" ASC) WHERE "status" = 'PENDING'` + *atomic lease* CTE `UPDATE ... RETURNING`; `@@index([status, createdAt])` (expurgo de `PUBLISHED` e filtro do admin) |
| **`AuditLog`** | Trilha de auditoria append-only (`REQ-SEC-35`) | Trigger PostgreSQL `prevent_audit_log_mutation()` bloqueia `UPDATE`/`DELETE` |
| **`Character` & `CharacterAttribute`** | Até 5 personagens por conta, vitais e 7 atributos base | `normalizedName` único; `@@index([accountId, createdAt(sort: Desc), id])`; alocação atômica `availableAttributePoints >= totalPoints` |
| **`CharacterSkill` & `InventoryItem`** | Posto/XP de skills salvas e itens em `BACKPACK`/`PLAZA_CHEST` (`MEL-46`/`MEL-54`) | `UNIQUE(characterId, skillId)`, `UNIQUE(characterId, container, slotIndex)`, `UNIQUE(characterId, equippedSlot)` e 4 `CHECK` constraints (`quantity`, `quality`, `durability`, `slotIndex`) |
| **`Book`** | Livros/crônicas do servidor (metadados; o texto vive no MinIO/S3 em `contentKey` com `contentSha256`) | `authorAccountId` nullable (`ON DELETE SET NULL` preserva livros `PUBLISHED` na exclusão LGPD), `BookModerationStatus`, `@@index([authorAccountId, updatedAt(sort: Desc), id])`, `@@index([authorCharacterId])`, `@@index([status, moderationStatus, publishedAt(sort: Desc), id])`, `CHECK` de assinatura obrigatória fora de `DRAFT` e `publishedAt` obrigatório em `PUBLISHED` |
| **`WorldObjectChange`** | Objetos fixos do mundo que mudaram (árvore cortada e quando volta), uma linha por objeto; a lista dos objetos fica em `apps/api/assets/world-regions` | PK `(mapId, objectId)`, índice `(mapId, regionId, objectId)`; sem dado de conta |
| **`DevkitAgentThread`** | Histórico persistido + estado HITL (`pendingApproval`) do `/devkit` | `@@index([accountId, updatedAt(sort: Desc), id])` + tabelas de checkpoint `PostgresSaver` |
| **`DevkitKnowledgeChunk`** | Chunks de docs/tokens/MCP Resources para RAG híbrido | `@@unique([sourcePath, chunkIndex])`, índice GIN FTS (`tsvector`) e suporte `pgvector` |

---

## 3. Regras Obrigatórias de Persistência e Performance

1. **Zero Efeito Externo Pré-Constraint (`P2002`):** mutações no Redis (ex.: códigos OTP) só ocorrem após o PostgreSQL confirmar `INSERT`/`UPDATE`.
2. **Transações Ultracurtas:** chamadas externas (Gemini/OAuth/SMTP), S3/MinIO ou publicações Kafka nunca ocorrem dentro de `prisma.$transaction()`.
3. **Projeção Estrita & Zero N+1:** os repositórios isolados (`account.repository.ts`, `auth-token.repository.ts`, `mfa-totp.repository.ts`, `passkey.repository.ts`, `account-oauth.repository.ts`, `character.repository.ts`, `inventory.repository.ts`, `character-skills.repository.ts`, `crafting.repository.ts`, `book.repository.ts`, `admin.repository.ts`, `devkit-thread.repository.ts`, `devkit-rag.repository.ts` e `outbox-event.repository.ts`) utilizam `select`/`include` explícitos e paginação validada por DTO Zod (`@covenant/shared`).
