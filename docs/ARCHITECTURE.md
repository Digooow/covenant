# Contrato de Qualidade — Diretrizes de Arquitetura e Padrões de Código (Covenant Engine)

> **Documento normativo do repositório.** Complementa o [`AGENTS.md`](../AGENTS.md) e subordina toda implementação à **precedência absoluta (`P0-CI`)** das regras de CI/CD e SonarQube em [`21-qualidade-de-codigo-sonarqube-e-regras.md`](21-qualidade-de-codigo-sonarqube-e-regras.md), estabelecendo o **Contrato de Qualidade** obrigatório para qualquer código novo ou refatorado na stack do Covenant Engine (`@covenant/shared`, `apps/api` e `apps/web`), impedindo a entrada de dívida técnica, acoplamento estrutural e **AI slop** (código gerativo genérico, prolixo, não otimizado ou cheio de boilerplate).

---

## Sumário

1. [Princípio Shift-Left e Design Ativo](#1-princípio-shift-left-e-design-ativo)
2. [Tratamento de Estado e Infraestrutura](#2-tratamento-de-estado-e-infraestrutura)
3. [Segurança e Validação (Fail-Fast)](#3-segurança-e-validação-fail-fast)
4. [Performance e Otimização (Banco de Dados)](#4-performance-e-otimização-banco-de-dados)
5. [Clean Code e Semântica (Anti-AI Slop)](#5-clean-code-e-semântica-anti-ai-slop)
6. [Diretrizes de Atuação para IA e Fluxo de Trabalho (Sessões Curtas)](#6-diretrizes-de-atuação-para-ia-e-fluxo-de-trabalho-sessões-curtas)
7. [Estratégia de Testes e Blindagem Anti-Regressão](#7-estratégia-de-testes-e-blindagem-anti-regressão)

---

## 1. Princípio Shift-Left e Design Ativo

O **Shift-Left** exige que erros arquiteturais, violações de contrato e falhas de segurança sejam barrados o mais cedo possível — no design, nos tipos em tempo de compilação (`@covenant/shared`) e na borda HTTP/WS — antes de alcançarem a regra de negócio ou o banco de dados.

### 1.1. A Infraestrutura Obedece ao Domínio (DIP)

- O núcleo de regras de negócio (`packages/shared/src/domain/` e services de domínio/aplicação em `apps/api` e `apps/web`) **não depende** de detalhes concretos de banco de dados, cache, HTTP, DOM ou broker de mensageria.
- Contratos, enums, constantes e schemas **Zod v4** residem exclusivamente em `@covenant/shared` como fonte única da verdade (*Single Source of Truth*). Front-end e back-end importam esses contratos — duplicação entre `apps/web` e `apps/api` é proibida.
- No Angular, stores e services de estado jamais acessam o DOM diretamente (`document.querySelector` / `querySelectorAll`); a interação com elementos de tela ocorre via diretivas declarativas e `viewChild`.

### 1.2. Separação Rigorosa de Responsabilidades (SoC)

```mermaid
flowchart LR
  Req["Requisição HTTP / WS"] --> Guard["Guards (Auth, CSRF, Throttler)"]
  Guard --> Pipe["ZodValidationPipe (Borda Fail-Fast)"]
  Pipe --> Ctrl["Controller (Transporte HTTP e Status Codes)"]
  Ctrl --> Svc["Service de Negócio (Orquestração e Domínio)"]
  Svc --> Repo["Repository / Port (Persistência Isolada)"]
  Repo --> PG[("PostgreSQL via Prisma")]
  Svc --> Redis[("Redis (Sessões, Cache, Lua)")]
  Svc --> S3[("MinIO / S3 (Presigned URLs)")]
  Repo --> Outbox["OutboxEvent (Mesma Transação ACID)"]
  Outbox -.-> Kafka[["Kafka / Redpanda"]]
```

- **Controllers são adaptadores finos de transporte:** recebem parâmetros já validados pelo `ZodValidationPipe`, delegam ao Service específico do caso de uso, definem cookies BFF ou status HTTP adequados e retornam a resposta serializada. **Nenhuma regra de negócio, cálculo, loop de domínio ou acesso direto ao Prisma/Redis pode existir dentro de um Controller.**
- **Services de negócio orquestram regras e invariantes:** mantêm coesão estrita (limite alvo de **~300 linhas** por service/store; **~150–200 linhas** por componente de UI), aplicando os 5 princípios **SOLID** e delegando persistência aos Repositórios.
- **Repositórios e Adaptadores Isolados:** consultas diretas via `PrismaService` não devem poluir Services de negócio. Toda query SQL/Prisma, projeção (`select`), join (`include`) e transação ACID pertence a um **Repository** (ou porta de persistência dedicada). *(Nota de evolução: qualquer módulo inicial que ainda chame `PrismaService` diretamente no service deve ser migrado para Repository dedicado sempre que sofrer alteração estrutural; código novo já nasce 100% isolado.)*

### 1.3. Exemplo Comparativo: Controller Puro + Repository Isolado

#### Proibido / AI Slop (Regra no Controller + Prisma vazando no Service)

```typescript
@Controller('characters')
export class CharactersController {
  constructor(private readonly prisma: PrismaService) {}

  @Post(':id/attributes/allocate')
  async allocate(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    if (!body.allocations) {
      throw new BadRequestException('Alocação inválida');
    }
    const existing = await this.prisma.character.findFirst({
      where: { id, accountId: req.user.id },
    });
    if (!existing || existing.availableAttributePoints < 1) {
      throw new ConflictException('Sem pontos');
    }
    return this.prisma.characterAttribute.update({
      where: { characterId: id },
      data: body.allocations,
    });
  }
}
```

#### Padrão Covenant (Borda Zod + Controller Fino + Service de Domínio + Repository Isolado)

```typescript
@Controller('characters')
export class CharactersController {
  constructor(private readonly charactersService: CharactersService) {}

  @Post(':id/attributes/allocate')
  @HttpCode(HttpStatus.OK)
  allocateAttributes(
    @CurrentAccount() account: AuthenticatedAccount,
    @Param('id', new ZodValidationPipe(CharacterIdParamSchema)) characterId: string,
    @Body(new ZodValidationPipe(AllocateCharacterAttributesSchema))
    payload: AllocateCharacterAttributesInput,
  ): Promise<CharacterSummary> {
    return this.charactersService.allocateAttributes(account.id, characterId, payload);
  }
}

@Injectable()
export class CharactersService {
  constructor(private readonly characterRepository: CharacterRepository) {}

  async allocateAttributes(
    accountId: string,
    characterId: string,
    payload: AllocateCharacterAttributesInput,
  ): Promise<CharacterSummary> {
    const owned = await this.characterRepository.findOwnedById(accountId, characterId);
    if (!owned) {
      throw new NotFoundException('Personagem não encontrado para esta conta.');
    }

    return this.characterRepository.allocateAttributesAtomic(accountId, characterId, payload);
  }
}
```

---

## 2. Tratamento de Estado e Infraestrutura

### 2.1. Backend Estritamente Stateless

- Instâncias NestJS **não guardam estado mutável em memória** (proibido `Map`/`Set` em RAM para sessões, bloqueios de login, contagem de tentativas ou presença de usuários; apenas cache efêmero de processo estritamente não-crítico ou *singleflight* de leitura idempotente sem estado de sessão).
- **Redis é a fonte única para estado transitório distribuído:**
  - Sessões **BFF opacas** (`sess:*`, `account_sessions:*`) vinculadas a cookies `HttpOnly` (`__Host-` / `__Secure-`); zero JWT trafegando em `localStorage` ou JS do navegador.
  - Códigos OTP (`otp:*`) e desafios temporários (WebAuthn, OAuth PKCE `state`).
  - Contadores de segurança e *rate limiting* (`rl:*`) executados **atomicamente via script Lua (`INCR` + `EXPIRE`)** — leitura (`GET`) seguida de gravação (`SET`) é proibida por criar janela de corrida (*TOCTOU*).
  - **Zero efeito externo pré-constraint:** nunca grave, sobrescreva ou apague chaves de OTP/sessão no Redis antes de uma operação SQL com constraint `UNIQUE` confirmar sucesso no PostgreSQL; erros `P2002` jamais podem apagar estado pertencente à conta já existente.

### 2.2. Gestão de Arquivos Isolada (MinIO / S3)

- Arquivos pesados (hoje, o conteúdo dos livros, no bucket `covenant-saves`; o bucket `covenant-assets` está reservado para assets e por enquanto só é verificado pela sonda de saúde) **nunca são armazenados no PostgreSQL** (proibido colunas `BYTEA` ou payloads Base64 pesados em `TEXT`/`JSONB`).
- Todo upload ou download de arquivo pesado opera exclusivamente contra **MinIO / S3** utilizando **URLs pré-assinadas (*Presigned URLs*)** de curta duração ou streaming autenticado após verificação de posse (`accountId`) e validação de tamanho/MIME/SHA-256.
- O PostgreSQL armazena **somente metadados estruturados** (`storageKey` controlada por UUID/slug do servidor, `sha256`, `fileSizeBytes`, `createdAt`). Nunca confie em caminhos ou chaves de objeto enviadas pelo cliente (prevenção contra *Path Traversal* em buckets).

### 2.3. Idempotência em Eventos e Consistência (Kafka / Redpanda)

- **Transactional Outbox com Atomic Lease:** o back-end nunca publica no Kafka no meio de uma transação HTTP. A mutação de domínio e o registro em `OutboxEvent` acontecem na mesma transação curta do PostgreSQL; o `OutboxRelayService` reivindica lotes usando CTE atômica (`WITH claimed AS (... FOR UPDATE SKIP LOCKED) UPDATE "OutboxEvent" SET "processedAt" = NOW() ... RETURNING ...`), liberando o lease (`processedAt: null`) apenas em falhas retentáveis.
- **Consumidores Idempotentes com Rollback de Trava:** como a entrega do Kafka/Redpanda é *at-least-once*, todo consumidor checa o `eventId` via `SET idemp:{group}:{eventId} 1 NX EX 86400` no Redis (ou chave única no PostgreSQL) antes de aplicar efeitos colaterais. **Se o efeito colateral (envio SMTP, persistência ou broadcast) falhar de forma transiente, o `catch` DEVE liberar a trava de idempotência (`releaseIdempotencyLock`) antes de relançar o erro** para permitir *retry* legítimo e eventual encaminhamento à Dead Letter Queue (`covenant.dlq.v1`).

---

## 3. Segurança e Validação (Fail-Fast)

### 3.1. Validação na Borda com DTOs e Schemas Rígidos

- Toda fronteira externa (`@Body`, `@Query`, `@Param`, eventos Socket.IO e mensagens consumidas do Kafka) **deve** passar por validação rigorosa via **schemas Zod v4** (`@covenant/shared`) e `ZodValidationPipe` antes de alcançar qualquer Service.
- Schemas de entrada devem rejeitar propriedades desconhecidas (`.strict()`) e validar limites explícitos (tamanhos de string, faixas inteiras, UUIDs, formatos de e-mail e paginação).
- Toda rota do NestJS nasce protegida pelo guard global de sessão; exceções públicas recebem explicitamente `@Public()`, e mutações autenticadas validam posse do recurso (`resource.accountId === account.id` contra **IDOR/BOLA**) além de origem via `CsrfOriginGuard`.

### 3.2. Zero Hardcoding e Boot Fail-Fast

- Credenciais de banco, `REDIS_URL`, `APP_ENCRYPTION_KEY`, chaves de API (`RESEND_API_KEY`, `S3_*`, `GOOGLE_*`) e segredos de sessão vêm **obrigatoriamente** de variáveis de ambiente.
- A API executa validação **fail-fast** na inicialização em `apps/api/src/config/env.schema.ts`: se qualquer variável obrigatória estiver ausente ou malformada, o processo aborta imediatamente **sem imprimir valores sensíveis** em log.

### 3.3. Sanitização Total contra Injeção de SQL e XSS

- **SQL Injection:** use exclusivamente o Prisma ORM tipado e parametrizado. Em consultas SQL nativas excepcionais (como CTEs de *atomic lease*), utilize apenas `prisma.$queryRaw` com *tagged template literals* parametrizadas — `$queryRawUnsafe` ou concatenação/interpolação manual de strings SQL são terminantemente proibidos.
- **XSS e Segurança HTTP/Front-end:** proibido `innerHTML`, `dangerouslySetInnerHTML`, `bypassSecurityTrustHtml` sem sanitização estrita ou inserção direta de HTML de usuário. URLs dinâmicas devem ser validadas contra esquemas `javascript:` e `data:` (exigindo `https:`). A borda HTTP aplica `helmet()` e CSP estrito sem `script-src 'unsafe-inline'` (mantendo `style-src 'unsafe-inline'` no front até adoção futura de `ngCspNonce`).
- **Logs e Erros Seguros:** o `GlobalExceptionFilter` nunca expõe stack traces, queries SQL, chaves ou PII ao cliente, emitindo logs estruturados em JSON com `correlationId`/`traceparent` sanitizados.

---

## 4. Performance e Otimização (Banco de Dados)

### 4.1. Tolerância Zero para o Problema N+1

- Todas as buscas relacionais devem carregar associações necessárias em **uma única ida ao banco**, utilizando `include` ou `select` aninhado nativo do Prisma.
- É **terminantemente proibido** executar consultas Prisma/SQL dentro de laços (`for`, `for...of`, `while`, `.map()`, `.forEach()`).
- **Projeção Estrita (Zero `SELECT *`):** toda consulta deve declarar `select: { ... }` explícito retornando somente os campos exigidos pelo contrato de saída — nunca exponha `passwordHash`, `totpSecretEncrypted` ou payloads JSONB volumosos em listagens.
- **Transações Ultracurtas:** jamais execute chamadas HTTP externas (Gemini/OAuth/Resend), uploads S3/MinIO ou publicações Kafka dentro de `prisma.$transaction()`.

### 4.2. Paginação Obrigatória desde a v1

- Todo endpoint REST que retorna coleções/listas **deve exigir paginação desde a primeira versão**:
  - **Paginação padrão (`limit` / `offset`):** validada na borda via schema Zod compartilhado (ex.: `limit` inteiro entre `1` e o teto do domínio, `offset >= 0`; os tetos atuais são `ADMIN_MAX_PAGE_LIMIT = 50` no admin, `50` no Devkit, `CHARACTER_LIST_MAX_LIMIT = 20` em personagens e `BOOK_LIST_MAX_LIMIT = 30` em livros, todos no `@covenant/shared`) e traduzida no Repositório para `take` e `skip`, retornando metadados (`items`, `total`, `limit`, `offset`).
  - **Paginação por Cursor (*Keyset Pagination*):** obrigatória para listas potencialmente gigantescas ou feeds ordenados (rankings, histórico de batalhas, logs de auditoria), usando cursor composto determinístico (`(createdAt, id)` ou `(score, id)`) para evitar degradação de `OFFSET` profundo.
- Consultas `.findMany()` sem `take` explícito são proibidas em endpoints da API.

### 4.3. Índices Bem Definidos no PostgreSQL

- Toda coluna usada em cláusulas `WHERE`, filtros de busca frequentes, chaves estrangeiras consultadas e colunas de ordenação (`ORDER BY`) deve possuir índice declarado em `apps/api/prisma/schema.prisma` ou migration SQL.
- Respeite a **Regra do Prefixo** em índices compostos (`@@index([accountId, status, createdAt(sort: Desc)])`): colunas de igualdade vêm primeiro; colunas de faixa ou ordenação vêm por último.
- Use **índices parciais** (`WHERE "status" = 'PENDING'`) em tabelas de fila/evento para manter os índices residentes em memória mesmo sob alto volume histórico.

### 4.4. Exemplo Comparativo: Zero N+1 + Paginação no Repositório

#### Proibido / AI Slop (Sem paginação, `SELECT *` e Query N+1 em Loop)

```typescript
async listAccountCharacters(accountId: string) {
  const characters = await this.prisma.character.findMany({ where: { accountId } });
  const result = [];
  for (const character of characters) {
    const attributes = await this.prisma.characterAttribute.findUnique({
      where: { characterId: character.id },
    });
    result.push({ ...character, attributes });
  }
  return result;
}
```

#### Padrão Covenant (Join Único no Repositório + Projeção Estrita + Paginação `limit`/`offset`)

```typescript
const DEFAULT_CHARACTERS_LIMIT = 20;
const MAX_CHARACTERS_LIMIT = 50;

@Injectable()
export class CharacterRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPaginatedByAccount(
    accountId: string,
    pagination: { limit?: number; offset?: number },
  ): Promise<PaginatedCharactersResult> {
    const limit = Math.min(pagination.limit ?? DEFAULT_CHARACTERS_LIMIT, MAX_CHARACTERS_LIMIT);
    const offset = Math.max(pagination.offset ?? 0, 0);

    const [items, total] = await this.prisma.$transaction([
      this.prisma.character.findMany({
        where: { accountId },
        take: limit,
        skip: offset,
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          name: true,
          originKey: true,
          level: true,
          updatedAt: true,
          attributes: {
            select: {
              physique: true,
              dexterity: true,
              stamina: true,
              magic: true,
              perception: true,
              willpower: true,
              handling: true,
            },
          },
        },
      }),
      this.prisma.character.count({ where: { accountId } }),
    ]);

    return { items, total, limit, offset };
  }
}
```

---

## 5. Clean Code e Semântica (Anti-AI Slop)

Código gerado às pressas costuma introduzir abstrações genéricas, desvios condicionais em pirâmide e strings soltas. No Covenant Engine, clareza de domínio e previsibilidade de leitura são requisitos obrigatórios de aprovação.

### 5.1. Nomenclatura Ubíqua

- Identificadores de arquivos, classes, funções e variáveis devem refletir com precisão o vocabulário de negócio do **Covenant Engine** (`claimPendingOutboxBatch`, `verifyAccountTotpCode`, `CharacterRepository`, `issuePresignedAssetUrl`, `AccountGdprService`).
- **Termos genéricos de *AI slop* são proibidos:** `dataHandler`, `processor`, `manager`, `helperUtil`, `handleData`, `processItem`, `temp`, `obj`, `res`, `info`, `doSomething`.

### 5.2. Fim das Strings e Números Mágicos

- Proibido espalhar literais soltos na lógica (`if (slot > 10)`, `status === 'PENDING'`, `ttl = 86400`).
- Use **Enums**, objetos **`as const`** ou **constantes semânticas estritamente tipadas** (`MAX_CHARACTERS_PER_ACCOUNT`, `KAFKA_TOPICS.WORLD_EVENTS`, `OutboxStatus.PENDING`, `OUTBOX_LEASE_SECONDS`, `HttpStatus.CONFLICT`).

### 5.3. Early Returns (Retorno Antecipado — Zero Código "Flecha")

- **Proibido `if/else` aninhados profundos (*arrow code*).**
- Valide todas as condições de erro, ausência de registro, permissão negada e estados inválidos **no topo da função** usando *Guard Clauses* que retornam ou lançam a exceção específica imediatamente.
- O **"caminho feliz" deve fluir em linha reta vertical no final da função** (aninhamento máximo de 2 níveis; funções curtas <= 40–50 linhas; TypeScript estrito com **zero `any`**).

### 5.4. Exemplo Comparativo: Anti-AI Slop vs. Early Returns

#### Proibido / AI Slop (Arrow Code + Nomes Genéricos + Números/Strings Mágicos)

```typescript
async processData(data: any, user: any) {
  if (data) {
    if (user && user.active) {
      const info = await this.repo.get(data.id);
      if (info) {
        if (info.status === 'READY') {
          if (data.amount <= 10) {
            return await this.doWork(info, data);
          } else {
            throw new BadRequestException('Limit exceeded');
          }
        } else {
          throw new ConflictException('Not ready');
        }
      } else {
        throw new NotFoundException('Missing');
      }
    } else {
      throw new ForbiddenException('Denied');
    }
  }
  throw new BadRequestException('Invalid');
}
```

#### Padrão Covenant (Linguagem Ubíqua + Constantes Tipadas + Guard Clauses / Early Return)

```typescript
const MAX_ATTRIBUTE_ALLOCATION = 10;

async allocateCharacterPoints(
  account: AuthenticatedAccount,
  command: AllocateCharacterPointsCommand,
): Promise<CharacterSummary> {
  if (!account.isActive) {
    throw new ForbiddenException('Conta de jogador inativa para alocação de atributos.');
  }
  if (command.points > MAX_ATTRIBUTE_ALLOCATION) {
    throw new BadRequestException(`Máximo de ${MAX_ATTRIBUTE_ALLOCATION} pontos por solicitação.`);
  }

  const character = await this.characterRepository.findOwnedById(account.id, command.characterId);
  if (!character) {
    throw new NotFoundException('Personagem não encontrado para esta conta.');
  }
  if (character.availableAttributePoints < command.points) {
    throw new ConflictException('Pontos de atributo disponíveis insuficientes.');
  }

  return this.characterRepository.allocatePoints(character.id, command);
}
```

---

## 6. Diretrizes de Atuação para IA e Fluxo de Trabalho (Sessões Curtas)

Todo agente de IA ou contribuidor atuando neste repositório deve seguir um ritmo disciplinado, rastreável e econômico:

1. **Mudanças Atômicas para Ciclos de 5 Prompts:**
   - Trabalhe em entregas pequenas, coesas e isoladas dentro do cluster de arquivos diretamente afetados (*Contratos `@covenant/shared` ↔ Implementação API/Web ↔ Testes ↔ Documentação*).
   - Estruture cada demanda para ser concluída, validada e publicada automaticamente em **`git commit` + `git push` (ou Pull Request em branch de feature) a cada ciclo de até 5 prompts** — evitando alterações gigantescas sem checkpoint, espera extra por deploy ou contaminação de escopo.
2. **Zero Boilerplate Desnecessário (Pragmatismo Declarativo):**
   - Não gere interfaces espelho sem polimorfismo real, getters/setters triviais, comentários óbvios descrevendo *o quê* o código faz, `// TODO` ou placeholders.
   - Prefira composição simples, funções puras, tabelas declarativas (`Record<Key, Handler>`) e validação explícita por schema Zod.
3. **Preservação da Regra Zero de UI e Legado da Fase 0 Removido:**
   - Os arquivos estáticos da Fase 0 (`index.html`, `css/style.css`, `js/app.js`) foram integralmente migrados para `apps/web`/`@covenant/shared` e removidos da raiz por desuso (referências preservadas em `docs/` e no histórico Git). Nunca simplifique os componentes 3D/visuais de `apps/web` nem remova seus assets (`apps/web/public/assets/`) sem solicitação explícita.
4. **Portão Obrigatório Pré-Commit/Pré-Push & Documentação Sincronizada:**
   - Durante a escrita e refatoração de código TypeScript, JavaScript, HTML/Angular e CSS/SCSS, aplique proativamente a skill **`sonarqube-clean-code`** e as regras consolidadas em [`21 — Qualidade de Código, SonarQube e Regras`](21-qualidade-de-codigo-sonarqube-e-regras.md) para aprovação já na primeira passagem.
   - Antes de declarar uma entrega pronta para `git commit` ou `git push` (skill **`sonarqube-quality-gate`**), execute na raiz:

     ```bash
     npm run typecheck && npm run audit:sonar:local && npm run format:check && npm run test && npm run build
     ```

   - Antes do `git push`, verifique também o estado remoto do SonarQube Cloud com `npm run audit:sonar` — o projeto opera sob **tolerância zero** (`Quality Gate OK`, **`0` issues de qualquer severidade**, **`0` Security Hotspots** e **`0` linhas/blocos duplicados**). Qualquer apontamento local ou remoto deve ser corrigido antes do push.
   - Para qualquer mudança de UI, rode também `npm run audit:ui` e realize conferência visual real em Desktop (`1440×900`) e Mobile (`375×812`).
   - Toda criação, alteração estrutural ou remoção exige atualização simultânea do [`README.md`](../README.md) e dos guias impactados em `docs/` (especialmente [`14 — Status Real`](14-status-e-changelog-implementacao.md)).
5. **Entrega Contínua Automática (Encerramento Obrigatório com Push ou Pull Request):**
   - Toda entrega concluída e aprovada nos portões `P0-CI` (`npm run verify:push` + `npm run audit:sonar` quando configurado) **DEVE** ser finalizada automaticamente pelo agente com `git commit` atômico e publicação remota no GitHub — seguindo [`.agents/rules/entrega-push-automatico.md`](../.agents/rules/entrega-push-automatico.md) e a skill [`covenant-entrega-continua`](../.agents/skills/covenant-entrega-continua/SKILL.md):
     - **Na branch `main`:** atualizar se necessário (`git fetch origin main` / `git pull --rebase origin main` limpo) e executar `git push origin main`.
     - **Em branch de feature (`feat/*`, `fix/*`, `chore/*`, `claude/*`, etc.):** executar `git push -u origin <branch>` e abrir ou confirmar o Pull Request contra `main` via `gh pr create --base main --fill` / `gh pr view`.
   - **Proibições absolutas:** jamais usar `--no-verify` para burlar hooks Git, jamais usar `git push --force` em `main` e jamais commitar `.env`, credenciais ou alterações fora do escopo da demanda.
   - **Acompanhamento de deploy:** após o push, execute `npm run audit:ci` e reporte na resposta final o hash do commit, a branch/PR e o status dos workflows (`CI Verification`, `Docs & Agent Skills Gate` e `Cloud Deploy`), eliminando a espera extra para testar em produção.
   - **Exceções únicas:** consultas sem modificação de arquivo, pedido explícito do usuário para manter alterações apenas locais ou bloqueio não resolvido nos portões `P0-CI`.

---

## 7. Estratégia de Testes e Blindagem Anti-Regressão

### 7.1. Regra Obrigatória de Geração de `.spec.ts` para Agentes de IA

- Todo agente de IA ou contribuidor (Antigravity, Cursor, Windsurf ou Copilot) que criar ou alterar um **Controller**, **Service**, **Repository**, **Guard**, **Pipe**, **Store** ou **Componente** em `@covenant/shared`, `apps/api` ou `apps/web` **DEVE** criar ou atualizar o arquivo `.spec.ts` correspondente na mesma entrega.
- Entregas sem cobertura unitária para *early returns* (guard clauses), limites de paginação, validação fail-fast na borda e invariantes de segurança serão reprovadas na revisão.
- No back-end NestJS, o isolamento do ORM em testes unitários usa `jest-mock-extended` via [`createDeepPrismaMock()`](../apps/api/src/testing/prisma-mock.helper.ts), evitando casts inseguros e acesso a banco em testes rápidos.

### 7.2. Quatro Camadas da Pirâmide de Testes

1. **Testes Unitários Rápidos (`npm run test`):**
   - `@covenant/shared` e `covenant-web` executam em **Vitest 5** (com `TestBed` e `HttpTestingController` no Angular 22 Zoneless, validando loaders, estados de erro/vazio/sucesso, rotas, guards e interceptors sem I/O real).
   - `covenant-api` executa em **Jest 30** + `jest-mock-extended`, cobrindo regras de negócio, pipes Zod, guards HTTP, filtros globais, repositórios Prisma, portas DIP/LSP e caos sem tocar em banco, Redis ou rede externa.
2. **Testes E2E de Borda HTTP (`npm run test:e2e:api`):**
   - Utilizam `Test.createTestingModule({ imports: [AppModule] })` + **Supertest** com infraestrutura controlada em memória para validar `ZodValidationPipe`, Helmet/CSP, `CsrfOriginGuard`, RBAC, cookies BFF `HttpOnly`, fluxo Google OAuth 2.0 PKCE simulado (`start -> callback -> /auth/me`), criação/alocação de personagens e runs/retomadas HITL em `/api/v1/devkit-agent`.
3. **Testes de Integração Real (`npm run test:integration:tc` e CI `integration-e2e`):**
   - Sobem containers descartáveis reais via **Testcontainers** (`PostgreSQL 16`, `Redis 7`, `Redpanda/Kafka` e `pgsty/silo` S3/MinIO) localmente ou via serviços no GitHub Actions, validando migrations Prisma, conflito `P2002`, scripts Lua atômicos, `GETDEL`, Transactional Outbox com *atomic lease* e upload/verificação SHA-256/remoção de objetos no S3.
4. **Jornadas Visuais E2E no Navegador (`npm run test:e2e:web` + `npm run audit:ui`):**
   - **Playwright** em Chromium/Edge executa fluxos completos de usuário (login BFF com cookie `HttpOnly`, desbloqueio de rota protegida, Estúdio 3D `/personagem`, Devkit IA `/devkit` e responsividade Mobile `375×812` sem erros de console).
   - `npm run audit:ui` valida contraste WCAG AA, backing de superfície, overflow horizontal e tipografia sobre o bundle de produção.

### 7.3. Escopo de Testes em Sessões de 5 Prompts

- Ao solicitar criação ou expansão de suítes de teste para agentes de IA, **limite o escopo a um único domínio ou camada por vez** (ex.: apenas testes unitários de `AuthService`, ou apenas jornada Playwright do Estúdio `/personagem`).
- Ao final de cada entrega, execute `npm run verify:push` (e `npm run audit:sonar` quando configurado), sincronize a documentação, publique automaticamente via `git commit` + `git push` (ou Pull Request em branch de feature) e confira o disparo do CI/deploy com `npm run audit:ci` antes de iniciar uma nova sessão.
