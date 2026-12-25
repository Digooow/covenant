# 13 — Dossiê Completo de Segurança e Blindagem (AppSec, Auth & Infra)

> **Objetivo deste documento:** consolidar todas as práticas, decisões criptográficas, controles de borda, blindagens de banco/cache/mensageria/WebGL, governança operacional/LGPD, requisitos normativos de segurança para IA/modelos e o plano de endurecimento em ondas para tornar o **Covenant Engine** resistente às classes críticas de ataque (**OWASP Top 10**, **OWASP API Security Top 10**, **OWASP Top 10 for LLM Applications** e **ASVS L2+**).
>
> **Regra de ouro:** todo controle abaixo está mapeado diretamente para o estado real do monorepo (implementado vs. lacuna aberta vs. requisito normativo condicional antes de habilitar módulos com IA/modelos) — nada genérico ou em contradição com o código.

---

## 1. Modelo de Ameaças (STRIDE) do Covenant Engine

```mermaid
flowchart TB
  Browser["Browser (Angular + Babylon.js 9 + Havok WASM)"] -->|"HTTPS / Cookies / CORS"| Edge["Borda HTTP (Proxy / CDN / Helmet)"]
  Browser -->|"WSS / Socket.IO"| WS["Gateways WebSocket (/ws/world e /ws/world-sync)"]
  Edge -->|"JSON / Zod"| API["API NestJS (apps/api)"]
  WS -->|"Handshake + Payload Zod"| API

  API -->|"Argon2id + Tokens/Sessão"| PG[("PostgreSQL 16 + Prisma 6")]
  API -->|"Cache + Rate Limit + Sessão + Ranking"| RD[("Redis 7")]
  API -->|"Outbox SKIP LOCKED"| Kafka[["Redpanda / Kafka"]]
  API -->|"Presigned URLs + Saves"| S3[("MinIO / Silo / Cloudflare R2")]
```

| Vetor / Ativo | Ameaça Principal (STRIDE) | Superfície no Projeto | Impacto se Explorado |
| :--- | :--- | :--- | :--- |
| **Sessão / Identidade** | Roubo de token via XSS, reuso de cookie, *session fixation*, força bruta e *timing enumeration* | `AuthModule`, `SessionAuthGuard`, `RbacGuard`, `AuthStore`, `authInterceptor` | Tomada de conta de jogador, gravação/exclusão indevida de slots e saves |
| **Cookies & Mutações** | **CSRF (*Cross-Site Request Forgery*)** em rotas que confiam no cookie de sessão/refresh | `POST /auth/refresh`, `/auth/logout` e futuros endpoints cookie-based | Renovação/encerramento ou mutação forçada por site terceiro malicioso |
| **Controle de Acesso** | **BOLA / IDOR** (*Broken Object Level Authorization*) e escalonamento entre Visitante e Jogador | `CharactersService`, `DevkitAgentService` e futuras tabelas de gameplay | Um jogador ler/alterar personagens ou threads de IA de outro usuário |
| **Integrações HTTP Externas** | **SSRF**, redirecionamento aberto e vazamento para rede interna | `GoogleOAuthHttpClient`, `MailService`, `DevkitLlmFactoryService` | Acesso indevido a metadados cloud ou endpoints internos |
| **WebSockets** | Conexão anônima em ações privadas, *flood* de pacotes de movimento/batalha, fraude de score/dano | `WorldGateway` (`/ws/world`), `WorldSyncGateway` (`/ws/world-sync`), que também vai receber os eventos de combate em tempo real (`MEL-43`) | Cheating no mundo e no combate (alcance, recarga, dano), teleporte indevido ou crash por broadcast em massa |
| **Front-end / 3D / WASM** | **XSS**, injeção de URL (`javascript:`), **Open Redirect** em `returnUrl`, abuso de memória GPU/WASM | `apps/web`, templates Angular, Babylon.js 9 + Havok WASM (`/assets/havok/` e `/assets/draco/`) | Execução de script no navegador, phishing de redirecionamento, travamento do cliente |
| **Dados, Cache & Kafka** | SQL Injection, vazamento de hash/segredo em erro ou log, *poison pill* no Kafka, *eviction* silenciosa | `PrismaService`, `RedisService`, `OutboxRelayService`, `WorldEventsConsumerService`, `GlobalExceptionFilter` | Perda de integridade, negação de serviço em partições Kafka, vazamento de PII/credenciais |
| **Storage S3/R2 & Docker** | Path traversal em chaves de arquivo, abuso de conteúdo/tamanho em uploads, container como `root`, segredos em Git | `docker-compose.yml`, `api.Dockerfile`, `BooksModule` (`S3_BUCKET_SAVES` / `covenant-assets`) | Exaustão de disco/RAM, acesso indevido entre contas (IDOR), comprometimento de runtime |

---

## 2. Radiografia Atual: Controles Implementados vs. Lacunas Abertas

Baseado na auditoria direta do código atual pós-**Hardening de Segurança, Concorrência & CI/CD** (após Fases 2A/2B/3/4A e Ondas 1–4 de [`ARCHITECTURE.md`](ARCHITECTURE.md)):

| Controle | Estado Atual no Código | Lacuna Aberta / Trade-off Documentado | Severidade Atual |
| :--- | :--- | :--- | :---: |
| **Hashing de senha & timing shield** | `argon2` (`argon2id`) + hash fictício gerado sob demanda (`getDummyHash()`) em [credentials-auth.service.ts](../apps/api/src/modules/auth/credentials-auth.service.ts) igualando latência quando o e-mail não existe | Resolvido. | **Resolvido** |
| **Armazenamento de sessão no navegador** | **Sessão Opaca BFF no Redis + cookies `HttpOnly`** em [session.service.ts](../apps/api/src/modules/auth/session.service.ts) e [session-cookies.util.ts](../apps/api/src/modules/auth/session-cookies.util.ts); **zero JWT no JS** e proxy same-origin Cloudflare Pages | Resolvido (`__Host-` ativo quando HTTPS sem `COOKIE_DOMAIN` e `SameSite != none`). | **Resolvido** |
| **Refresh Token, Rotação & Revogação Imediata** | Token opaco (`randomBytes`), digest HMAC-SHA256 (`CryptoService.sha256Hex`) no Postgres, `familyId`, detecção de reuso, grace window de `10s`, revogação imediata no Redis via `/auth/logout` e expurgo periódico ativo a cada 6h em [session-management.service.ts](../apps/api/src/modules/auth/session-management.service.ts) | Resolvido. | **Resolvido** |
| **Consumo one-time sem TOCTOU (OAuth / Passkey / OTP)** | `GETDEL` atômico (`consumeString` / `consumeJson`) em [redis.service.ts](../apps/api/src/infra/redis.service.ts) usado por [google-oauth.service.ts](../apps/api/src/modules/auth/google-oauth.service.ts) e [passkey.service.ts](../apps/api/src/modules/auth/passkey.service.ts); `DEL` atômico no [otp.service.ts](../apps/api/src/modules/auth/otp.service.ts) + contadores Lua (`INCR` + `EXPIRE`) | Resolvido. | **Resolvido** |
| **OIDC RS256 & WebAuthn FIDO2** | Verificação RS256 estrita por JWKS cacheado (`iss`, `aud`, `nonce`, `exp`, `email_verified`) em [google-oidc.verifier.ts](../apps/api/src/modules/auth/google-oidc.verifier.ts) sem auto-link em conta não verificada; Passkeys + TOTP criptografado | Resolvido. | **Resolvido** |
| **Proteção CSRF** | [CsrfOriginGuard](../apps/api/src/common/guards/csrf-origin.guard.ts) global validando `Sec-Fetch-Site`, `Origin`/`Referer` contra `CORS_ORIGINS`, bloqueio de `Content-Type` de formulário e rejeição de mutação com cookie sem `Origin`/`same-origin` | Resolvido. | **Resolvido** |
| **Rate Limiting Distribuído** | `@nestjs/throttler` conectado ao [RedisThrottlerStorage](../apps/api/src/common/guards/redis-throttler.storage.ts) (script Lua atômico no Redis + fallback local limitado a `2.000` entradas), limites estritos por rota (`/login`, `/register`, `/refresh`, `/verify-email`, `/resend-verification`, `/forgot-password`, `/reset-password`, `/mfa/totp/*`, `/mfa/verify`, `/passkeys/*` com `userVerification: 'required'`, `DELETE /auth/me`, `GET /auth/me/export`) e trava `(IP, email)` no login | Fallback em memória preserva throttle básico por réplica mesmo em indisponibilidade transitória do Redis. | **Baixa** |
| **Cabeçalhos HTTP, CSP & Body Limits** | API com `helmet()` (`defaultSrc: 'none'`, `frameAncestors: 'none'`, `baseUri: 'none'`, `CORP: same-site`), `Permissions-Policy`, `TRUST_PROXY`, `bodyParser: false` + `express.json({ limit: '64kb' })`, validação estrita de `x-correlation-id` e tratamento `413`/`400`/`500` em [global-exception.filter.ts](../apps/api/src/common/filters/global-exception.filter.ts); Front com CSP + HSTS em [apps/web/public/_headers](../apps/web/public/_headers) (`script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com`, `worker-src 'self' blob:`, `connect-src 'self' blob: https://cloudflareinsights.com`, `font-src 'self' data:`, `form-action 'self' https://accounts.google.com` para Draco WASM, Havok WASM, modelos `.glb`, Cloudflare Web Analytics e Google OAuth sem `ws: wss:` wildcard) e timeout `35s` + stripping *hop-by-hop* / `502` seguro em [api-proxy.ts](../apps/web/cloudflare/api-proxy.ts) | `style-src` no front ainda usa `'unsafe-inline'` até adoção futura de `ngCspNonce`; `COOP`/`COEP` para `SharedArrayBuffer` ficam para o `MEL-28`. | **Média** |
| **Validação de Entrada & SSRF** | `ZodValidationPipe` `.strict()` em corpo/query/params, `CharacterIdParamSchema`, `DevkitThreadIdParamSchema`, `offset <= 10_000`, `redirect: 'error'` em `GoogleOAuthHttpClient` e `MailService`, e validação Zod na ida/volta do Redis | Resolvido. | **Resolvido** |
| **WebSockets (`/ws/world`)** | [WorldGateway](../apps/api/src/modules/world/world.gateway.ts) rejeita `!origin` em `NODE_ENV=production`, valida `CORS_ORIGINS` com normalização e aplica cota simultânea (`10` conexões/IP, `1000` globais) com log `WS_CONNECTION_LIMIT_HIT` e IP anonimizado (`ipHash`) | Conexão permanece read-only para o ticker público na topbar; mutações autenticadas de mundo já operam no namespace dedicado `/ws/world-sync`. | **Baixa** |
| **WebSockets (`/ws/world-sync`)** | [WorldSyncGateway](../apps/api/src/modules/world/world-sync.gateway.ts) exige origem permitida e sessão BFF autenticada já no middleware `afterInit` (`server.use`), aplica cotas (`10`/IP, `1000` globais) e mantém presença multi-aba; cada `world:move` passa por Zod (`WORLD_MAP_IDS`), limite de `20` intenções/s e `resolveAuthoritativeMove`; a posição salva para o retorno vem só da âncora validada pelo servidor; `world:teleport` (`.strict()`) só vale para sessão `ADMIN` (`canTeleportInWorld`) | Fan-out ainda por instância: com mais de uma réplica falta o adapter Redis do Socket.IO (`MEL-18`) | **Média** |
| **Open Redirect no Front** | [auth.guard.ts](../apps/web/src/app/core/guards/auth.guard.ts) restringe `targetRoute` por `SAFE_INTERNAL_ROUTE_PATTERN` (`^\/(?:[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*)?$`, em `@covenant/shared`) e o callback Google redireciona apenas para `WEBAUTHN_ORIGIN` | Resolvido. | **Resolvido** |
| **Segredos, Logs & Supply Chain** | [StructuredLoggerService](../apps/api/src/common/telemetry/structured-logger.service.ts) aplica redação recursiva (`authorization`, `cookie`, `password`, `token`, `otp`, `Bearer`, query OAuth, `ipHash`), `audit-parity-checks.mjs` bloqueia regressões de RBAC/MCP/Passkey/TOTP/Deploy; Docker Compose usa `${VAR:?}`, `COOKIE_SECURE` e bind `127.0.0.1:`; `ci.yml` executa **Gitleaks**, **Trivy** (`CRITICAL`) e `npm audit --omit=dev --audit-level=high` (`0` vulnerabilidades com `overrides` na raiz); `deploy.yml` é condicionado por `workflow_run` ao sucesso do CI | Resolvido (`overrides` em `package.json` mantidos atualizados contra transitivas `high`). | **Resolvido** |

---

## 3. Camada 1 — Blindagem de Autenticação (Evoluindo além do JWT Padrão)

A crítica mais importante ao fluxo atual é estrutural: **em uma arquitetura onde front-end e back-end convivem sob o mesmo domínio/proxy (`127.0.0.1:4200` -> `/api` e `/socket.io`, ou domínio/subdomínio único em produção), expor um JWT Bearer ao JavaScript do navegador é risco desnecessário**.

### 3.1. Comparativo das Arquiteturas Alvo de Sessão

| Critério | **Opção A: Sessão Opaca no Redis + Cookie `HttpOnly` (BFF Puro — Recomendado)** | **Opção B: JWT Hardened (`EdDSA` + Revogação `jti` no Redis + Cookie/Bearer)** |
| :--- | :--- | :--- |
| **Token acessível via JavaScript (XSS)** | **Zero.** O browser nunca recebe token no JSON nem envia `Authorization: Bearer`. | Em Cookie `HttpOnly`: zero no JS. Em Bearer RAM: ainda exposto a XSS ativo. |
| **Revogação instantânea (logout/ban/troca de senha)** | **Imediata (`< 1ms`).** `DEL sess:{sidHash}` no Redis invalida HTTP e novas conexões WS na hora. | Exige consulta adicional de blacklist `jti` ou `sessionVersion` no Redis em toda requisição protegida (perde a vantagem "stateless"). |
| **Superfície criptográfica** | ID opaco de 256 bits (`randomBytes(32)`); nenhum parser JWT, sem risco de `alg=none` ou confusão de chave. | Requer pinagem estrita de algoritmo (`EdDSA`/`ES256`), `iss`, `aud`, rotação de chave `kid`. |
| **Compatibilidade com WebSocket (`/ws/world` e `/ws/world-sync`)** | Excelente no modelo **same-origin / proxy** (handshake envia o cookie `HttpOnly` automaticamente; servidor valida no Redis). | Funciona tanto por cookie quanto por token no `auth` do handshake, útil se um cliente não-browser externo existir no futuro. |
| **Dependência operacional** | Exige alta disponibilidade do **Redis** para autenticar (que já é crítico para cache, ranking e idempotência no Covenant). | Em fallback extremo sem Redis, assinatura pode validar expiração curta, mas sem revogação imediata. |

### 3.2. Arquitetura Alvo Recomendada: BFF com Sessão Opaca no Redis + Refresh Rotacionado

```mermaid
sequenceDiagram
  actor Account as "Navegador (Angular)"
  participant API as "NestJS AuthController"
  participant Redis as "Redis 7 (Sessões Ativas)"
  participant PG as "PostgreSQL (Refresh Family)"

  Account->>API: "POST /api/v1/auth/login (email, senha)"
  API->>PG: "Busca Account (ou executa Argon2id dummy)"
  API->>Redis: "SET sess:{sidHash} = {accountId, username, familyId} EX 900"
  API->>PG: "Grava RefreshToken SHA-256 + familyId (TTL 7d)"
  API-->>Account: "200 OK JSON { account, sessionState } + Set-Cookie __Host-covenant_session (HttpOnly, SameSite=Lax, Path=/)"
  Note over Account,API: "Set-Cookie __Secure-covenant_refresh (HttpOnly, SameSite=Lax, Path=/api/v1/auth)"

  Account->>API: "POST /api/v1/characters + Origin/Sec-Fetch-Site válidos"
  Note right of Account: "Browser anexa cookie de sessão automaticamente"
  API->>Redis: "GET sess:{sidHash} (< 2ms)"
  API-->>Account: "200 OK"

  Account->>API: "POST /api/v1/auth/logout"
  API->>Redis: "DEL sess:{sidHash} (revogação imediata)"
  API->>PG: "Revoga toda a familyId do RefreshToken"
  API-->>Account: "204 No Content + Clear-Cookie"
```

### 3.3. Autenticação Moderna Sem Atrito (Adicional à Sessão)

- **Passkeys (WebAuthn / FIDO2):**
  - Fluxo resistente a *phishing* vinculado à origem (`rpID`) com desafio criptográfico único gravado no Redis (`TTL 120s`).
  - Nova tabela `AccountPasskey` no Prisma (`credentialId`, `publicKey`, `counter` monotônico anti-clonagem, `transports`, `deviceType`).
- **Login Social via OAuth2 + OIDC PKCE (`S256`):**
  - Provedor ativo: **Google OAuth2 / OIDC** (`google-oauth.*`, com verificação `RS256` JWKS);
  - `state` (anti-CSRF) + `nonce` + `code_verifier` armazenados exclusivamente no lado do servidor/Redis ligados a cookie `HttpOnly` temporário;
  - Tabela `AccountOAuthAccount` vinculando `(provider, providerAccountId)` sem sobrescrever conta existente de mesmo e-mail não verificado (*Account Takeover Prevention*) e bloqueando segundo vínculo Google distinto por conta.

### 3.4. Controles Obrigatórios em Qualquer Estratégia de Auth

1. **Equalização de Tempo no Login (Anti-*Timing Enumeration*):**
   - Pré-computar um hash Argon2id fictício (`DUMMY_ARGON2_HASH`) na inicialização do `AuthService`. Se o `email` não existir no banco, executar `await argon2.verify(DUMMY_ARGON2_HASH, input.password)` antes de responder `401 Credenciais inválidas.`, mantendo exatamente a mesma latência (`~40–100ms`). (hoje: o hash fictício é gerado sob demanda e guardado em memória por `CredentialsAuthService.getDummyHash()`; não existe constante `DUMMY_ARGON2_HASH`.)
   - Padronizar mensagens de `/register` quando possível ou aplicar cooldown por IP para impedir coleta de e-mails cadastrados.
2. **Throttling Multidimensional em Banco/Redis no Login:**
   - Limitar por **IP + e-mail normalizado** (5 falhas -> bloqueio temporário de 5 min no Redis para a dupla `(ip, email)`, com resposta `429`; chave `login_fail:*` em `CredentialsAuthService`, impedindo *credential stuffing* distribuído sem causar bloqueio permanente da conta por atacante).
3. **Semântica Máxima de Cookies em Produção (`NODE_ENV=production`):**
   - Prefixos **`__Host-`** / **`__Secure-`** quando sobre HTTPS sem atributo `Domain`:
     - Cookie de Sessão: `__Host-covenant_session` (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`).
     - Cookie de Refresh: `__Secure-covenant_refresh` (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/api/v1/auth`).
   - Em desenvolvimento HTTP local (`http://127.0.0.1:4200`), manter nomes sem prefixo `__Host-` quando `COOKIE_SECURE=false` somente fora de produção (`env.schema.ts` bloqueia `COOKIE_SECURE=false` e `env-refinements.util.ts` via `validateProductionEndpoints` bloqueia `http://`, loopback e `.local` em `CORS_ORIGINS`, `MAIL_FROM`, `SMTP_HOST` com `smtp`, `GOOGLE_REDIRECT_URI` com Google OAuth ativo, `WEBAUTHN_RP_ID` e `WEBAUTHN_ORIGIN` com `NODE_ENV=production`), enquanto [`session-cookies.util.ts`](../apps/api/src/modules/auth/session-cookies.util.ts) sempre declara flags literais `httpOnly: true` e `secure: true` e [`CryptoService.sha256Hex`](../apps/api/src/common/security/crypto.service.ts) usa HMAC-SHA256 chaveado via HKDF.
4. **Expurgo Automático de Sessões:**
   - Expurgo periódico a cada `6h` em `SessionManagementService` removendo `RefreshToken` expirados ou revogados há mais de `7` dias (mesma janela para os dois casos), junto com `OutboxEvent` já publicados (ver §7.1).
5. **Regra de Segredos e Políticas de Senha:**
   - Mínimo de **8 caracteres** no schema atual (`PasswordSchema` — padrão NIST SP 800-63B, recomendando passphrases de 12+ caracteres ao usuário), máximo até **128** (aceitando espaços sem regras arbitrárias que enfraquecem senhas), nunca truncando antes do Argon2id.
   - Se mantiver JWT (`EdDSA`/`ES256` ou `HS256`): exigir segredo com entropia alta (`>= 256 bits`) no `.env`, validar `algorithms`, `iss: 'covenant-api'` e `aud: 'covenant-web'`, e incluir `jti` + verificação de revogação no Redis.

---

## 4. Camada 2 — Segurança Web: Anti-CSRF, XSS, CSP e Redirecionamento Seguro

### 4.1. Defesa em Profundidade Contra CSRF

Como cookies `HttpOnly` são anexados automaticamente pelo navegador, todas as rotas de mutação (`POST`, `PUT`, `PATCH`, `DELETE`) devem passar por um **`CsrfOriginGuard` global**:

1. Exigir `SameSite=Lax` (ou `Strict` onde não quebre retorno de OAuth2) em todos os cookies de sessão e refresh.
2. Verificar os cabeçalhos modernos **Fetch Metadata** enviados pelo navegador:
   - Rejeitar (`403`) requisições com `Sec-Fetch-Site: cross-site` em métodos mutáveis (exceto endpoints estritamente públicos que não lêem cookies, se houver).
3. Validar explicitamente `Origin` (e `Referer` como fallback para clientes sem `Origin`) contra a allowlist `CORS_ORIGINS` em todo `POST`/`PUT`/`PATCH`/`DELETE` autenticado por cookie (exigindo presença de `Origin` ou `Sec-Fetch-Site: same-origin` em navegadores).
4. Bloquear `Content-Type: text/plain` ou `application/x-www-form-urlencoded` nas rotas JSON da API REST para que formulários HTML simples cross-origin não consigam disparar requisições sem *preflight* CORS.

### 4.2. Content Security Policy (CSP) e Hardening HTTP

O `helmet()` e os cabeçalhos do proxy edge protegem o **Angular + Babylon.js 9 + Havok WASM** sem enfraquecer diretivas:

| Diretiva / Header | Valor em Produção (`_headers` / `helmet()`) | Justificativa Técnica no Covenant |
| :--- | :--- | :--- |
| `default-src` | `'self'` | Bloqueia qualquer origem externa não autorizada por padrão |
| `script-src` | `'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com` | Zero `'unsafe-inline'` e zero `'unsafe-eval'` JS; `'wasm-unsafe-eval'` habilitado para decodificação WASM do Draco (`/assets/draco/`), física Havok (`/assets/havok/HavokPhysics.wasm`) e script do Cloudflare Web Analytics |
| `style-src` | `'self' 'unsafe-inline'` *(evolução futura: nonces via `ngCspNonce`)* | Eliminar `'unsafe-inline'` futuramente usando nonce dinâmico do Angular (`CSP_NONCE`) |
| `img-src` | `'self' data: blob:` | Assets autorais WebP/PNG/SVG (`ATLAS-82`) e snapshots de WebGL |
| `media-src` | `'self' blob:` | Trilhas e efeitos táteis locais via Web Audio |
| `connect-src` | `'self' blob: https://cloudflareinsights.com` | API BFF same-origin, WebSocket `/ws/world` & `/ws/world-sync`, decodificação local `.wasm`/`.glb` via `@babylonjs/loaders` e beacon do Web Analytics |
| `worker-src` | `'self' blob:` | Web Workers do `DracoDecoder` (Babylon.js), `world-gen.pool.ts` e `world-atlas-map.worker.ts` |
| `font-src` | `'self' data:` | Fontes OFL auto-hospedadas em `assets/fonts/` |
| `frame-ancestors` | `'none'` | Previne **Clickjacking** |
| `object-src` | `'none'` | Bloqueia plugins legados (Flash/PDF embutido) |
| `base-uri` | `'self'` | Impede ataques de hijacking de `<base href>` |
| `form-action` | `'self' https://accounts.google.com` | Restringe destinos de `<form>` ao próprio domínio e ao fluxo OAuth do Google |
| `Cross-Origin-Opener-Policy` / `COEP` | `same-origin` / `credentialless` *(planejado no `MEL-28`)* | Habilita `SharedArrayBuffer` e threads WASM com isolamento de processo (*Spectre mitigation*) |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=()` | Desativa APIs de hardware sensíveis não utilizadas pela aplicação |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` *(apenas HTTPS)* | Obriga TLS contínuo em produção |

### 4.3. Segurança no Front-end Angular (`apps/web`)

- **Zero bypass de sanitização:** proibido `bypassSecurityTrustHtml`, `bypassSecurityTrustScript` e `[innerHTML]` com entradas de usuário, prompts de IA ou nomes de personagens.
- **Validação estrita de URLs de mídia e links:** todo asset ou link vindo da API passa por Zod (`z.url()`) e por verificação explícita `protocol === 'https:'` (bloqueando `javascript:` e `data:text/html`).
- **Prevenção de Open Redirect:** ao validar `targetRoute` / `returnUrl` após login em [auth.guard.ts](../apps/web/src/app/core/guards/auth.guard.ts) e [`GoogleOAuthController`](../apps/api/src/modules/auth/google-oauth.controller.ts), aceitar exclusivamente caminhos relativos internos compatíveis com `SAFE_INTERNAL_ROUTE_PATTERN` (`/inicio`, `/personagem`, `/devkit`, `/biblioteca`, `/mundo/explorar`, `/admin`, `/mundo`, `/combate`), rejeitando `//evil.com`, `https://...` ou `\`.
- **Zero exposição de segredos em bundle ou Storage:** `localStorage` e `sessionStorage` só podem guardar preferências não sensíveis (`covenant_perf_pref`, volume e listas de áudio `covenant_audio_*`, cenário `covenant_cenario_*`) — **nunca tokens, emails ou IDs privados manipuláveis para bypass de autorização**.

---

## 5. Camada 3 — Blindagem da API NestJS (`apps/api`)

1. **BOLA / IDOR Zero (Regra Inviolável em Todos os Serviços):**
   - Toda consulta/mutação em recursos de usuário (`Character`, `DevkitAgentThread` e futuras entidades de gameplay) recebe `account.id` extraído exclusivamente da sessão/token validado no servidor e inclui `accountId` diretamente na cláusula `where` da query Prisma (`where: { id: characterId, accountId }`).
   - Nunca aceitar `accountId` no corpo JSON (`CreateCharacterSchema.strict()` já bloqueia campos extras).
2. **Hardening de Integrações Externas (OAuth, SMTP/Resend & Gemini):**
   - Validar respostas externas e estados de sessão com schemas Zod `.safeParse(...)` e `redirect: 'error'` em clientes HTTP de saída.
3. **Rate Limiting Distribuído com Redis & Quotas de Payload:**
   - Conectar `@nestjs/throttler` ao **Redis** (`RedisService`) para que múltiplas réplicas compartilhem contadores de limite.
   - Definir limites por rota:
     - `/api/v1/auth/login` e `/register`: `5–10 req/min` por IP + janela progressiva por e-mail;
     - `/api/v1/auth/refresh`: `20 req/min`;
       - Global fallback: `120 req/min`.
   - Limite explícito de corpo no Express (`bodyParser: false` + `json({ limit: '64kb' })`) em [app.setup.ts](../apps/api/src/app.setup.ts). Não há parser `urlencoded`: a API só aceita JSON, e o `CsrfOriginGuard` recusa `application/x-www-form-urlencoded`, `text/plain` e `multipart/form-data` nas rotas mutáveis. O `trust proxy` vem da variável `TRUST_PROXY` (inteiro de `0` a `5`, padrão `0` = desligado), que deve ser o número exato de proxies confiáveis à frente da API (em produção, `1`, atrás do proxy Azure/Cloudflare) para evitar falsificação de `X-Forwarded-For`.
4. **Sanitização de Erros & Prevenção de Vazamentos:**
   - [global-exception.filter.ts](../apps/api/src/common/filters/global-exception.filter.ts) nunca devolve `stack`, código Prisma (`P2002`, SQL) ou chaves de ambiente; apenas `{ code, message, correlationId }`.
   - Adicionar higienização em logs de requisições/exceções para mascarar automaticamente cabeçalhos `authorization`, `cookie`, `set-cookie` e chaves `password`/`token`/`secret`.

---

## 6. Camada 4 — WebSockets Seguros (`/ws/world` e `/ws/world-sync`)

| Controle WebSocket | Estado Atual (Implementado) | Evolução Planejada (`MEL-18` / `MEL-43`) |
| :--- | :--- | :--- |
| **Autenticação no Handshake** | `/ws/world` entrega apenas ticker público read-only; `/ws/world-sync` exige sessão BFF `AUTHENTICATED` no Redis via [`WorldSocketSessionResolver`](../apps/api/src/modules/world/world-socket-session.resolver.ts) lendo o cookie `HttpOnly` no handshake | Os eventos de combate em tempo real (`MEL-43`) entram no mesmo `/ws/world-sync` e herdam este handshake autenticado |
| **Validação de Origem (`CORS` WS)** | `isAllowedWebSocketOrigin` ([`websocket-edge-policy.ts`](../apps/api/src/modules/world/websocket-edge-policy.ts)) via `ConfigService` e [`ConfiguredIoAdapter`](../apps/api/src/infra/configured-io.adapter.ts) **rejeita `Origin` ausente quando `NODE_ENV=production`** e valida `CORS_ORIGINS` normalizada (sem ler `process.env` nos gateways) | Mantido estrito por allowlist em todos os namespaces |
| **Cota de Conexões por IP** | Limite ativo em `WorldGateway`: máx. `10` sockets simultâneos por IP e `1000` globais (`WS_CONNECTION_LIMIT_HIT` + `disconnect(true)`) | Ligar o adapter Redis do Socket.IO em `/ws/world-sync` (`MEL-18`) para escalar com múltiplas réplicas |
| **Validação Zod & Flood por Evento** | `world:join`, `world:move` e `world:teleport` validados por schemas Zod `.strict()` + limite de `20` mensagens/s por socket em `/ws/world-sync` | Aplicar o mesmo padrão aos eventos de combate em tempo real (`combat:*`, `MEL-43`), com limite próprio por evento |
| **Autoridade 100% no Servidor** | `WorldSyncService` calcula distância máxima pela emenda do mapa, dobra posição (`wrapPosition`) e calcula pouso (`resolveTeleportLanding`) | Estender autoridade do servidor para o combate em tempo real (`MEL-43`: alcance, recarga, stamina e dano calculados no servidor) e construções/vilas (`MEL-35`) |

---

## 7. Camada 5 — Infraestrutura de Dados: PostgreSQL, Redis, Kafka/Redpanda e S3/MinIO

### 7.1. PostgreSQL + Prisma ORM

- **Separação de migrations vs. runtime stateless:** [api.Dockerfile](../infra/docker/api.Dockerfile) **não executa** `prisma migrate deploy` no startup nem carrega o CLI `/opt/prisma` em runtime; as migrations rodam em **etapa única pré-deploy** no [.github/workflows/deploy.yml](../.github/workflows/deploy.yml) via `DATABASE_URL_UNPOOLED`, eliminando competição entre réplicas simultâneas e permitindo uso de role restrita (`DML` sem `DDL`) para a aplicação em nuvem.
- **SSL obrigatório em nuvem:** `DATABASE_URL` no Neon/Supabase sempre com `?sslmode=verify-full` (ou padrão TLS estrito gerenciado).
- **SQL bruto seguro (`MEL-32` / `MEL-33` — Concluído):** todas as queries raw em [outbox-event.repository.ts](../apps/api/src/modules/events/outbox-event.repository.ts) e [`devkit-rag.repository.ts`](../apps/api/src/modules/devkit-agent/devkit-rag.repository.ts) usam exclusivamente *tagged template literals* parametrizadas (`$queryRaw`/`$executeRaw`), com bloqueio estático contra `$queryRawUnsafe`/`$executeRawUnsafe` ativo em [`apps/api/eslint.config.mjs`](../apps/api/eslint.config.mjs), [`scripts/security-parity-checks.mjs`](../scripts/security-parity-checks.mjs) e CI/CD.
- **Concorrência & EDoS no `DevkitAgentModule` (`MEL-30` — Concluído):** claim atômico via `updateMany` condicional por `status` em [`devkit-thread.repository.ts`](../apps/api/src/modules/devkit-agent/devkit-thread.repository.ts) e [`devkit-turn-claim.util.ts`](../apps/api/src/modules/devkit-agent/devkit-turn-claim.util.ts) antes de `runTurn`/`resumeTurn`, além de reserva/liquidação/estorno atômico do orçamento diário via scripts Lua no Redis em [`devkit-agent-security.service.ts`](../apps/api/src/modules/devkit-agent/devkit-agent-security.service.ts), cobertos por testes de concorrência com `Promise.all`.
- **Higiene periódica (`OutboxEvent` & `RefreshToken`):** [SessionManagementService](../apps/api/src/modules/auth/session-management.service.ts) executa expurgo periódico a cada `6h` (janela de retenção de `7` dias) removendo `RefreshToken` expirados/revogados e `OutboxEvent` já publicados.

### 7.2. Redis 7 (Segregação de Domínios e Política de Eviction)

- **Alerta crítico de arquitetura Redis:**
  - Dados **voláteis recomputáveis** ou caches auxiliares toleram `eviction` (`allkeys-lru`), mas **Sessões opacas (`sess:*`), Idempotência Kafka (`idemp:*`), Rate Limiting (`rl:*`) e Orçamento Diário de IA (`ai:devkit:budget:*`) NÃO podem sofrer despejo aleatório** se o cache crescer.
  - **Solução prática:** usar `noeviction` no Redis principal controlando limite máximo do volume máximo esperado em Redis, **ou** separar instâncias/databases lógicos distintos no ambiente gerenciado.
- **Produção Upstash / Redis gerenciado:** exigir TLS (`rediss://`), senha forte e ACL impedindo comandos administrativos perigosos (`FLUSHALL`, `FLUSHDB`, `CONFIG`, `EVAL` se desnecessário) para o usuário da API.

### 7.3. Redpanda / Kafka

- **Autenticação & Criptografia com broker gerenciado:** SASL (`PLAIN` / `SCRAM-SHA-256` / `SCRAM-SHA-512`) + TLS habilitados. Desde 2026-12-25 a produção roda sem broker (`KAFKA_ENABLED=false`), e os eventos não saem do processo da API.
- **Validação na entrada e saída (*Defense in Depth*):** produtor valida evento via `WorldTickerEventSchema.parse` dentro da transação; consumidor valida novamente com `.safeParse(...)` e encaminha mensagens corrompidas (*poison pills*) para `covenant.dlq.v1` sem travar a partição nem aplicar efeitos duplicados (`SET idemp:... NX EX 86400`).
- **Teto de DLQ & Privacidade:** nunca gravar `password`, `email` sensível ou `cookie` em `payload` de `OutboxEvent`, já que eventos em `covenant.world.events.v1` são transmitidos globalmente no Ticker e auditáveis no Redpanda Console.

### 7.4. Object Storage (MinIO / Silo / Cloudflare R2)

- **Buckets privados por padrão:** `mc anonymous set none` já aplicado em `infra/docker/docker-compose.yml` para `covenant-assets` e `covenant-saves`.
- **Livros dos jogadores (`BooksModule`):** o texto nunca sai do bucket privado por URL pública; a API lê o objeto `books/{id}/rev-{n}-{nonce}.md`, confere o SHA-256 gravado no PostgreSQL e só entrega livros `PUBLISHED` ou do próprio autor (IDOR bloqueado por `authorAccountId` em toda consulta). Chaves passam por `assertSafeStorageKey`, conteúdo é normalizado (sem caracteres de controle) e renderizado como texto (interpolação Angular, sem `innerHTML`).
- **Zero Path Traversal em chaves S3:** chaves sempre derivadas no back-end (ex.: `books/${bookId}/rev-${revision}-${nonce}.md` ou `assets/...`), jamais montadas por input textual do usuário.
- **Upload/Download seguro de Assets e Saves:**
  - Emissão de **Presigned URL com expiração curta (`60s`)** e `ContentLengthRange` fixo quando uploads diretos forem habilitados;
  - Validação do checksum **SHA-256**, tipo MIME/cabeçalho esperado e teto rígido de tamanho no back-end antes de persistir metadados.

---

## 8. Camada 6 — Containers Docker, Supply Chain & CI/CD DevSecOps

1. **Hardening do Container da API ([api.Dockerfile](../infra/docker/api.Dockerfile)):**
   - Multi-stage (`node:22-slim`), copiando `dist/`, `node_modules` de produção com `.prisma/client` gerado (sem CLI `/opt/prisma` e sem pasta `prisma/` de migrations), além de `docs/`, `AGENTS.md`, `README.md` e `apps/web/src/styles/_tokens.scss` usados pelas tools do MCP (os assets 3D saíram da imagem da API em 2026-12-17);
   - Execução sem privilégios (`USER node`), `HEALTHCHECK` apontando para `/health/live` e `CMD ["node", "apps/api/dist/main.js"]`;
   - Para ambientes orquestrados adicionais: aplicar `read_only: true`, `cap_drop: [ALL]`, `security_opt: [no-new-privileges:true]` e tetos de memória/CPU.
2. **Pipeline de Segurança & Integração Real ([ci.yml](../.github/workflows/ci.yml)):**
   - **Secret Scanning:** `gitleaks` em container (`--no-git --redact`) executado antes de `npm ci` (apoiado por [`.gitleaks.toml`](../.gitleaks.toml)) em todo push/PR;
   - **Dependências (SCA):** `npm ci` + `npm audit --omit=dev --audit-level=high` bloqueante (`0` vulnerabilidades via `overrides` + `@prisma/config`) e geração de **SBOM CycloneDX**;
   - **Qualidade Estática, Zero Duplicação & SonarQube Gate (`ci.yml`):** `npm run lint` (`eslint-plugin-sonarjs` + `no-await-in-loop` + complexidade/profundidade/tamanho), `npm run audit:duplication` (`jscpd` a `0%` respeitando `.sonarcloud.properties`) e job bloqueante `sonarqube` ([`scripts/sonar-quality-gate.mjs`](../scripts/sonar-quality-gate.mjs) reprovando qualquer issue de qualquer severidade, Security Hotspot `TO_REVIEW` ou duplicação);
   - **Varredura de Imagem (Trivy):** `aquasecurity/trivy-action` pinado por commit SHA imutável (`v0.36.0`) falhando o pipeline em vulnerabilidades `CRITICAL` na imagem `covenant-api:ci`;
   - **Backing Services Reais no CI:** job dedicado `integration-e2e` provisionando `pgvector/pgvector:pg16`, `redis:7-alpine`, `apache/kafka:3.9.2` e `pgsty/silo` reais, aplicando `prisma migrate deploy` e executando [app.integration-spec.ts](../apps/api/test/app.integration-spec.ts), separado das 7 suítes HTTP/WS ([app.e2e-spec.ts](../apps/api/test/app.e2e-spec.ts), [world-sync.e2e-spec.ts](../apps/api/test/world-sync.e2e-spec.ts), etc.).
3. **Observabilidade de Segurança (Alertas Acionáveis):**
   - Eventos estruturados com `errorCode` explícito em [StructuredLoggerService](../apps/api/src/common/telemetry/structured-logger.service.ts) (com redação automática $O(n)$ anti-ReDoS em [`log-redactor.util.ts`](../apps/api/src/common/telemetry/log-redactor.util.ts) de segredos/tokens/PEM/e-mail/PII e checagem preventiva em [`security-parity-checks.mjs`](../scripts/security-parity-checks.mjs)):
     - `REFRESH_REUSE_DETECTED`
     - `LOGIN_RATE_LIMIT_HIT`
     - `CSRF_ORIGIN_BLOCKED`
     - `WS_CONNECTION_LIMIT_HIT`
     - `AI_PROVIDER_TIMEOUT` (ainda não emitido no código)
     - `REDIS_THROTTLE_DEGRADED`
     - `PURGE_EXPIRED_WARN`

---

## 9. Governança Ampliada de Segurança, Privacidade, Operações e IA (35 Controles)

> **Contexto real da arquitetura:** com a introdução do [`DevkitAgentModule`](../apps/api/src/modules/devkit-agent/devkit-agent.module.ts) (LangChain + LangGraph `StateGraph` + `@langchain/google-genai` com fallback determinístico offline + ponte `@covenant/mcp/server`), os controles essenciais de runtime da **Onda 5 — Gate Pré-IA** (`#1, #2, #3, #4, #6, #7, #8, #13, #16, #17, #18, #29, #35`) passaram a operar em código antes de qualquer inferência LLM ou execução sensível de tool MCP. Controles complementares de plataforma/governança em nuvem (`WAF`, `KMS`, alertas externos, *drift*, *Red Teaming* periódico e assinatura de payloads) seguem documentados como evolução contínua.

### 9.1. Pilar 1 — Acesso, Borda e Controle de Permissões (`#1, #2, #16, #20, #23, #28, #33, #34`)

| # | Controle | Estado Atual no Código | Lacuna / Extensão Adicionada | Regra & Implementação Alvo (`REQ-SEC`) |
| :-: | :--- | :--- | :--- | :--- |
| **1** | **Autenticação forte para chamadas de API** | **Implementado no BFF + Server-Side LLM Key:** sessões opacas no Redis + cookies `__Host-`/`__Secure-`, Argon2id, TOTP, Passkeys FIDO2 e Google OAuth PKCE; `GEMINI_API_KEY` permanece restrita ao servidor (`env.schema.ts` -> `DevkitLlmFactoryService`, nunca exposta ao navegador). | Para múltiplos consumidores internos ou gateway ML dedicado no futuro, adicionar tokens M2M escopados/HMAC ou mTLS entre serviços. | Exigir `SessionAuthGuard` + MFA para rotas humanas e credenciais server-side isoladas / M2M assinadas sem exposição no client (**`REQ-SEC-01`**). |
| **2** | **Autorização baseada em escopos e papéis (RBAC)** | **Implementado (Onda 4 + Personagem + Livros + `DevkitAgentModule` + `AdminModule`):** `@Roles(...)` (`VISITOR`, `PLAYER`, `MODERATOR`, `ADMIN`) e `@Scopes(...)` (`world:read`, `character:read`, `character:write`, `account:read`, `account:manage`, `devkit:run`, `ops:audit`, `ops:admin`) no [`RbacGuard`](../apps/api/src/common/guards/rbac.guard.ts) com política *deny-by-default* em todas as rotas privadas (`AuthController`, `MfaController`, `GoogleOAuthController`, `CharactersController`, `BooksController`, `DevkitAgentController`, `AdminController` com `AdminMfaGuard`) e preservação de `Account.role` no refresh/passkey. | Manter revisão contínua de escopos ao introduzir novos módulos (`MEL-43`, `MEL-35`). | Manter *deny-by-default* em qualquer novo controller/handler e princípio do menor privilégio (**`REQ-SEC-02`**). |
| **16** | **Limitação de capacidade contra geração/execução automática de comandos** | **Implementado para o Assistente Devkit (*Least Agency*):** o grafo LangGraph expõe exclusivamente `10` tools `@covenant/mcp` com schemas Zod estritos, sandbox de path (`path-sandbox.util.ts`) e scripts fechados por *allowlist* (`workspace-runner.service.ts`), bloqueando execução arbitrária de shell/SQL e exigindo **HITL** antes de `run_workspace_check` e gravação em `generate_procedural_texture`. | Manter a proibição de execução livre conforme novos agentes/tools surgirem. | Proibir execução automática de código/comandos gerados por IA no servidor; ferramentas expostas devem usar schemas Zod estritos, whitelist e confirmação humana explícita (**`REQ-SEC-16`**). |
| **20** | **Rotinas de revisão de permissões concedidas a terceiros** | **Não coberto:** operadores listados na LGPD ([doc 16](16-cookies-lgpd-e-requisitos.md)), mas sem cadência formal de auditoria de escopos e chaves. | Faltam rotina periódica e checklist de revisão de tokens, roles IAM, webhooks e escopos OAuth (Cloudflare, Azure, Neon, Upstash, Aiven, Resend, Google). | Instituir revisão trimestral obrigatória (e imediata após incidentes ou saída de mantenedores) com rotação de chaves e poda de escopos ociosos (**`REQ-SEC-20`**). |
| **23** | **Controle estrito de acesso aos logs e métricas sensíveis** | **Parcial -> Endurecido (Doc 19):** `StructuredLoggerService` mascara segredos/PII e registra apenas `req.path`; `GET /api/v1/admin/telemetry` exige RBAC `ADMIN` + `ops:admin` + MFA (a rota duplicada `/system/telemetry` saiu em 2026-12-17); stack local (`Grafana`, `Prometheus`, `Loki`, `Tempo`, `OTel`) vinculada exclusivamente a `127.0.0.1` com `GF_AUTH_ANONYMOUS_ENABLED=false` e `GF_USERS_ALLOW_SIGN_UP=false`. | Em ambiente cloud/produção, manter RBAC/SSO administrativo ou VPN sobre consoles (Redpanda Console, logs Azure e dashboards Grafana). | Restringir consoles de observabilidade e logs por SSO/RBAC administrativo, rede privada/VPN ou túnel autenticado e proibir exposição pública sem auth (**`REQ-SEC-23`**). |
| **28** | **Proteção contra DDoS e WAF (Web Application Firewall)** | **Parcial:** Cloudflare Pages na borda web + `RedisThrottlerStorage` na API + body limit JSON `64kb` + cota WS (`10`/IP, `1000` globais). | Falta WAF com regras gerenciadas OWASP/bot-mitigation na borda da API e bloqueio de tráfego direto à origem Azure fora do proxy/WAF. | Ativar regras gerenciadas WAF + anti-bot + rate limit L7 no Cloudflare antes do runtime NestJS/IA e restringir ingress direto da origem Azure por header/IP confiável (**`REQ-SEC-28`**). |
| **33** | **Prevenção contra SSRF (Server-Side Request Forgery)** | **Implementado pós-DNS (Onda 4 + Fase 4B):** utilitário [`assertSafeOutboundUrl`](../apps/api/src/common/http/safe-outbound-http.ts) ativo em `GoogleOAuthHttpClient` e `ResendEmailTransport` (transporte Resend do `MailService`) (allowlist HTTPS + `redirect: 'error'` + bloqueio RFC1918/loopback/`169.254.169.254`/IPv6 local pós-DNS). | Se futuras *tools* de IA buscarem hosts arbitrários dinâmicos, considerar fixação do IP validado em conector customizado contra *DNS rebinding* em janelas curtas. | Manter allowlist estrita de domínios HTTPS, `redirect: 'error'` e bloqueio pós-DNS antes de qualquer fetch externo/IA (**`REQ-SEC-33`**). |
| **34** | **Configuração estrita de CORS e CSP** | **Implementado com ressalva:** `CORS_ORIGINS` explícito em [app.setup.ts](../apps/api/src/app.setup.ts) (`credentials: true`), `!origin` bloqueado no `WorldGateway` em prod, `helmet()` e CSP em [apps/web/public/_headers](../apps/web/public/_headers) (`script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com`, `connect-src 'self' blob: https://cloudflareinsights.com`, `font-src 'self' data:`, `object-src 'none'`, `frame-ancestors 'none'`, `form-action 'self' https://accounts.google.com`). | `style-src` no front ainda usa `'unsafe-inline'` até adoção de `ngCspNonce`; `COOP`/`COEP` para `SharedArrayBuffer` permanecem para `MEL-28`. | Manter zero wildcard (`*`) em CORS, remover `'unsafe-inline'` via `ngCspNonce` e manter isolamento estrito de CSP por rota e ambiente (**`REQ-SEC-34`**). |

### 9.2. Pilar 2 — Privacidade e Proteção de Dados (`#4, #5, #6, #8, #10, #18, #19, #26, #30`)

| # | Controle | Estado Atual no Código | Lacuna / Extensão Adicionada | Regra & Implementação Alvo (`REQ-SEC`) |
| :-: | :--- | :--- | :--- | :--- |
| **4** | **Logging mínimo e seguro (zero PII)** | **Coberto na API/Web/DevkitAgent:** redação recursiva no `StructuredLoggerService`, HTTP logs só com `req.path`, Kafka ticker/RUM sem PII e `DevkitAgentService` registra apenas `accountHash` SHA-256 truncado + metadados de tokens/tools sem gravar prompt bruto nos logs estruturados. | Manter auditoria contínua para qualquer novo canal de telemetria de IA. | Proibir logging de prompts/respostas com PII, e-mails, tokens ou IPs em claro; usar apenas hashes correlacionados e metadados operacionais (**`REQ-SEC-04`**). |
| **5** | **Criptografia de ponta a ponta (em trânsito e em repouso)** | **Parcial:** HTTPS/TLS + HSTS na borda, `sslmode=verify-full` no Postgres, `rediss://` TLS, mTLS+SASL no Kafka e AES-256-GCM para TOTP, grace refresh e Outbox de e-mail. | Falta cobertura documental explícita para criptografia gerenciada em repouso (KMS/disco/snapshots/S3-R2) e proteção ponta a ponta para cargas sensíveis em eventual pipeline de IA. | Exigir TLS 1.2+/1.3 estrito em todos os saltos, criptografia em repouso com rotação de chaves (KMS + `APP_ENCRYPTION_KEY`) e cifragem adicional para payloads sensíveis (**`REQ-SEC-05`**). |
| **6** | **Tokenização de dados sensíveis pré-modelo** | **Implementado no Assistente Devkit (`DevkitAgentSecurityService.scrubPromptPii`):** mascara e-mails, tokens `Bearer`, JWTs, DSNs (`postgresql://`/`redis://`), chaves PEM e padrões de API keys (`AIza...`, `ghp_...`, `AKIA...`, etc.) antes do envio ao LangGraph/Gemini e antes de persistir a thread. | Pseudonimização reversível via cofre poderá ser adicionada se futuros casos de uso precisarem referenciar entidades reais. | Substituir/redigir PII (`email`, `accountId`, `ip`, credenciais) antes de qualquer inferência externa/interna de modelo (**`REQ-SEC-06`**). |
| **8** | **Sanitização de saída contra segredos e chaves internas** | **Implementado para API + Assistente Devkit:** `GlobalExceptionFilter`, `env.schema.ts`, `StructuredLoggerService` e `DevkitAgentSecurityService.sanitizeAgentOutput` aplicam DLP (`scrubPromptPii`) e truncamento (`24_000` caracteres) nas respostas antes do envio ao cliente. | Estender para novas integrações generativas que venham a ser criadas no futuro. | Aplicar detector de padrões de segredos (chaves API, JWTs, `Bearer`, strings de conexão, PII) na saída antes da entrega ao cliente (**`REQ-SEC-08`**). |
| **10** | **Detectores de vazamento de dados e exfiltração** | **Parcial (CI + Redação DLP):** **Gitleaks** no `ci.yml` e redação DLP ampliada (JWT, PEM e e-mail) em `StructuredLoggerService`, além de *rate limit* em `GET /auth/me/export`. | Falta detecção comportamental automatizada de exfiltração anômala em runtime (scrapes em série / alertas de volume em exports). | Manter Gitleaks + DLP em logs/auditoria e implantar alertas de volume/exfiltração anômala em runtime (**`REQ-SEC-10`**). |
| **18** | **Consentimento explícito para uso/processamento de dados pessoais** | **Coberto para cookies/conta LGPD e Assistente Devkit (`PrivacyConsentSchema.aiAssistantOptIn`):** `PrivacyConsentStore` e `DevkitAgentService` exigem opt-in explícito e revogável (`aiConsentAccepted: true` exigido por `RunDevkitAgentInputSchema` e `ResumeDevkitAgentApprovalSchema` na API) antes de enviar prompts ao grafo LangGraph/Gemini, somado a `GET /auth/me/export` e `DELETE /auth/me`. | Se dados operacionais forem usados futuramente para personalização de jogo ou fine-tuning, incluir nova finalidade separada no consentimento. | Exigir opt-in granular e revogável no `PrivacyConsentSchema` antes de qualquer processamento por IA ou treinamento com dados do usuário (**`REQ-SEC-18`**). |
| **19** | **Políticas automatizadas de retenção e deleção (TTL)** | **Parcial:** TTLs Redis (`15m` sessão, `10m` OTP, `24h/7d` cache), retenção `3d` no Kafka, expurgo `6h` (`7d`) de `RefreshToken`/`OutboxEvent` e `DELETE /auth/me`. | Falta matriz formal automatizada de TTL para logs operacionais/auditoria, snapshots inativos e eventual histórico de prompts/respostas de IA. | Definir TTLs máximos automáticos por classe de dado (logs `<= 30–90d`, prompts/contextos efêmeros `<= 24h` ou zero retenção em provedores) com expurgo automatizado (**`REQ-SEC-19`**). |
| **26** | **Testes de privacidade diferencial / anonimização estrutural** | **Não coberto.** | Sem validação formal contra reidentificação caso datasets agregados (batalhas, rankings, telemetria ou treino) sejam compartilhados ou usados em ML. | Exigir *k*-anonimato, agregação mínima de coorte ou testes de privacidade diferencial (`epsilon` documentado) antes de publicar datasets ou treinar modelos (**`REQ-SEC-26`**). |
| **30** | **Cofre de segredos centralizado** | **Parcial:** GitHub Actions Secrets, segredos criptografados em Azure Container Apps/Cloudflare Pages, `.env` local validado por `env.schema.ts` e Gitleaks no CI. | Sem cofre único dedicado (Azure Key Vault, HashiCorp Vault ou Doppler) com rotação automática centralizada e auditoria de leitura entre ambientes. | Migrar credenciais de produção/staging (`DATABASE_URL`, `APP_ENCRYPTION_KEY`, chaves de API e eventuais tokens de IA) para cofre centralizado com rotação periódica e zero `.env` estático em servidores (**`REQ-SEC-30`**). |

### 9.3. Pilar 3 — Segurança de Conteúdo e Comportamento do Modelo (`#7, #9, #11, #14, #15, #22, #24`)

| # | Controle | Estado Atual no Código | Lacuna / Extensão Adicionada | Regra & Implementação Alvo (`REQ-SEC`) |
| :-: | :--- | :--- | :--- | :--- |
| **7** | **Filtragem ativa de prompts maliciosos na entrada** | **Implementado para o Assistente Devkit:** `ZodValidationPipe` `.strict()` em `@covenant/shared` (`RunDevkitAgentInputSchema`), `SystemMessage` separado do `HumanMessage` e [`DevkitAgentSecurityService.assertSafeDevkitPrompt`](../apps/api/src/modules/devkit-agent/devkit-agent-security.service.ts) bloqueando padrões de *prompt injection*, extração de instruções/env (`process.env`) e comandos destrutivos (`rm -rf`, `child_process`, `; drop table`). | Se o catálogo agêntico crescer para chat comunitário aberto, evoluir para classificador contextual complementar. | Separar instruções de sistema de dados não confiáveis, validar tamanho/formato por Zod e aplicar filtragem ativa antes da inferência (**`REQ-SEC-07`**). |
| **9** | **Filtros de conteúdo seguro na camada de saída** | **Não coberto:** há prevenção de XSS/HTML injection, mas não moderação semântica de texto gerado. | Sem bloqueio automático de injúria, violência explícita, discurso de ódio ou conteúdo impróprio em respostas generativas ou futuras áreas sociais. | Aplicar filtro de moderação na camada de saída (e em futuras entradas de texto livre comunitário) com fallback neutro seguro (**`REQ-SEC-09`**). |
| **11** | **Treinamento e fine-tuning com dados anotados e auditáveis** | **Não coberto:** plataforma não treina nem ajusta modelos próprios hoje. | Ausência de governança de linhagem (*data lineage*), curadoria e licença para eventual conjunto de treino/RAG. | Proibir uso de dados não auditados, sem consentimento (`#18`) ou sem procedência registrada em fine-tuning ou bases RAG (**`REQ-SEC-11`**). |
| **14** | **Testes adversariais regulares (Red Teaming)** | **Não coberto.** | Sem bateria periódica de ataque adversarial visando extração de prompt, bypass de guardrails ou abuso lógico de modelo. | Executar suíte automatizada + sessões periódicas de *Red Teaming* antes do go-live de qualquer módulo com IA e após mudanças de modelo/prompt (**`REQ-SEC-14`**). |
| **15** | **Avaliação técnica e mitigação de vieses (bias)** | **Não coberto.** | Sem métricas de equidade e neutralidade para respostas ou classificações baseadas em modelo. | Exigir benchmark de avaliação de vieses (*fairness/bias evaluation*) e revisão de prompts/pesos antes de promover modelos à produção (**`REQ-SEC-15`**). |
| **22** | **Sandboxing para isolar execução dinâmica de código sugerido pela IA** | **Parcial (WASM isolado no browser):** física Havok e decodificador Draco rodam em sandbox WebAssembly; `run_workspace_check` no servidor só aceita scripts allowlisted e exige aprovação HITL. | Nenhum isolamento dedicado caso a plataforma passe a executar dinamicamente código ou scripts arbitrários sugeridos por IA. | Proibir execução no processo principal da API; qualquer execução dinâmica futura exige sandbox efêmero isolado (container/microVM/WebWorker sem rede, filesystem read-only e cota estrita de CPU/RAM/tempo) (**`REQ-SEC-22`**). |
| **24** | **Assinatura e verificação de integridade de respostas** | **Parcial:** verificação SHA-256 em livros no S3 (`BooksModule`) e `RS256` JWKS em OIDC. | Sem assinatura criptográfica (HMAC/Ed25519) para respostas/decisões geradas dinamicamente por modelo em fluxos de alta criticidade. | Assinar payloads/respostas críticas (ex.: decisões competitivas, artefatos auditáveis ou respostas verificáveis) e validar assinatura antes de persistir ou exibir (**`REQ-SEC-24`**). |

### 9.4. Pilar 4 — Monitoramento, Operações e Conformidade (`#3, #12, #13, #17, #21, #25, #27, #29, #31, #32, #35`)

| # | Controle | Estado Atual no Código | Lacuna / Extensão Adicionada | Regra & Implementação Alvo (`REQ-SEC`) |
| :-: | :--- | :--- | :--- | :--- |
| **3** | **Rate limiting configurado por chave ou por usuário** | **Implementado por Usuário/IP (Onda 4 + DevkitAgent):** [`AccountThrottlerGuard`](../apps/api/src/common/guards/account-throttler.guard.ts) sobre `RedisThrottlerStorage` Lua chaveia por `account:{accountId}` autenticado ou `ip:{addr}` (incluindo `@Throttle` `15/min` em `/devkit-agent/{runs,threads/:threadId/resume}`), somado à trava `(IP, email)` no login, cota WS por IP e orçamento diário de tokens por `accountId` em Redis Lua (`#29`). | Adicionar cota dedicada por `apiKeyId` caso tokens M2M externos sejam emitidos no futuro. | Manter cota por `accountId`/IP em Redis Lua e orçamento por `apiKeyId`/tokens em chamadas de modelo (**`REQ-SEC-03`**). |
| **12** | **Monitoramento contínuo de performance e deriva (`data/model drift`)** | **Parcial:** OTel, métricas RED/USE, `FpsWatchdog` e RUM cobrem latência, erro HTTP e FPS WebGL. | Sem rastreamento de queda de qualidade semântica, alucinações ou *data/model drift* em modelos/heurísticas em produção. | Definir métricas de qualidade/latência/distribuição de entrada-saída e alertas de *drift* com reavaliação programada (**`REQ-SEC-12`**). |
| **13** | **Versionamento controlado e rollback rápido de modelos em produção** | **Implementado para o Assistente Devkit (`DEVKIT_AGENT_PROMPT_VERSION` + env):** imagens Docker versionadas no `deploy.yml`, `DEVKIT_AGENT_PROMPT_VERSION` (`'devkit-graph-v2'`) e `provider`/`modelName` gravados em cada `DevkitAgentThread`, mais troca imediata via `GEMINI_MODEL` e `AI_PROVIDER_MODE` (`auto` / `gemini` / `deterministic`). | Para múltiplos prompts A/B sem reconfiguração de ambiente, adicionar registro de versões em tabela ou Config Service dinâmico. | Registrar versão exata de modelo/prompt em cada resposta auditada e manter chave rápida de rollback (`AI_PROVIDER_MODE=deterministic` / `GEMINI_MODEL`) (**`REQ-SEC-13`**). |
| **17** | **Gatilhos de revisão humana (`Human-in-the-loop`) para alto risco** | **Implementado (LangGraph HITL + LGPD):** no [`DevkitLangGraphOrchestrator`](../apps/api/src/modules/devkit-agent/devkit-langgraph.orchestrator.ts), chamadas às tools sensíveis `run_workspace_check` e `generate_procedural_texture` (com gravação) pausam no nó `approval_gate` via `interrupt()`, persistem estado `AWAITING_APPROVAL` em `PostgresSaver`/`MemorySaver` + `DevkitAgentThread` e só prosseguem após `POST /devkit-agent/threads/:threadId/resume` auditado; somado à confirmação em 2 etapas de `DELETE /auth/me`. | Expandir fluxo HITL para futura moderação comunitária e desbloqueio manual de contas nas Fases 5–6. | Bloquear efetivação automática de ações críticas/sensíveis até aprovação humana auditada (**`REQ-SEC-17`**). |
| **21** | **Alertas automatizados e playbooks de resposta rápida a incidentes** | **Parcial -> Alertas Provisionados (Doc 19):** `6` `errorCode`s estruturados emitidos via `StructuredLoggerService` (`AI_PROVIDER_TIMEOUT`, listado no §8, ainda não é emitido) + regras em [`alerts.yml`](../infra/observability/prometheus/alerts.yml) (`CovenantHigh5xxErrorRate`, `CovenantHighHttpLatencyP95`, `CovenantKafkaDlqMessagesDetected`, `CovenantLowRedisCacheHitRatio`, `CovenantPostgresDown`, `CovenantRedisDown`, `CovenantClientCrashSpike`). | Faltam canais externos de despacho (Alertmanager webhook/e-mail/on-call em produção) e playbooks formais passo a passo para contenção. | Configurar alertas automatizados por severidade e manter **Playbooks IRP** (roubo de sessão/reuso de refresh, brute-force, vazamento de chave, exfiltração, indisponibilidade de dependência) (**`REQ-SEC-21`**). |
| **25** | **Documentação clara de limitações arquitetônicas e casos proibidos** | **Parcial -> Formalizado:** aviso legal em [README.md](../README.md) e trade-offs neste dossiê. | Consolidado na **Seção 9.5** abaixo. | Limitações conhecidas e Política de Uso Proibido (AUP) mantidas em dia a cada fase (**`REQ-SEC-25`**). |
| **27** | **Contratos e SLAs mapeando responsabilidades e garantias** | **Parcial -> Formalizado:** operadores LGPD ([doc 16](16-cookies-lgpd-e-requisitos.md)) e SLOs de performance ([doc 11](11-performance-hardware-gates-e-mobile.md)). | Consolidado na **Seção 9.6** abaixo. | Matriz de Responsabilidade Compartilhada e SLAs mantidos por provedor e fase (**`REQ-SEC-27`**). |
| **29** | **Proteção contra EDoS (Economic Denial of Sustainability)** | **Implementado no Runtime do Assistente Devkit (`REQ-SEC-29`):** [`DevkitAgentSecurityService`](../apps/api/src/modules/devkit-agent/devkit-agent-security.service.ts) impõe `AI_MAX_OUTPUT_TOKENS` (`<= 8192`), limite por turno/thread e orçamento diário atômico por `accountId` em Redis Lua (`ai:devkit:budget:{accountId}:{YYYY-MM-DD}` com `AI_DAILY_TOKEN_BUDGET`, HTTP `429` ao zerar), além de `RunDevkitAgentInputSchema` limitado a `2000` chars. | Configurar alertas e *hard limits* externos de faturamento na conta Google Cloud/Gemini em produção. | Manter teto Zod + orçamento atômico por usuário/dia em Redis Lua e configurar *hard billing limits* nos provedores cloud (**`REQ-SEC-29`**). |
| **31** | **Escaneamento de dependências (SCA / SBOM)** | **Implementado (Onda 4 + Hardening CI):** [ci.yml](../.github/workflows/ci.yml) executa `npm audit --omit=dev --audit-level=high` (`0` vulnerabilidades `high`/`critical` após `overrides` de `deepmerge-ts`, `effect` e `ws` com `@prisma/config` na raiz), **Trivy** (`os,library`, `CRITICAL`) na imagem `covenant-api:ci` e gera/publica artefato **SBOM CycloneDX** (`sbom-cyclonedx.json`). | Manter atualização contínua dos `overrides` caso novos alertas `high` surjam em transitivos. | Manter SBOM CycloneDX + Trivy + `npm audit --audit-level=high` bloqueante a cada build (**`REQ-SEC-31`**). |
| **32** | **Testes de segurança no CI/CD (SAST e DAST)** | **Parcial (SAST + Sonar Gate bloqueantes; falta DAST):** [ci.yml](../.github/workflows/ci.yml) executa **CodeQL** (`sast`), ESLint com `eslint-plugin-sonarjs` + `no-await-in-loop` + `max-params` + `prefer-optional-chain`/`prefer-readonly`, `audit:duplication` (`0%` CPD + paridade estática TS/HTML/SCSS incluindo prevenção de ReDoS `S8786` e Security Hotspots), TypeScript, Gitleaks, Trivy, `app.e2e-spec.ts`, `integration-e2e` e job bloqueante **`sonarqube`** ([sonar-quality-gate.mjs](../scripts/sonar-quality-gate.mjs) reprovando `>0` issues/hotspots/duplicação no SonarCloud), apoiado pelas skills preventivas `sonarqube-clean-code` e `sonarqube-quality-gate` ([doc 21](21-qualidade-de-codigo-sonarqube-e-regras.md)). | Falta suíte **DAST** automatizada (OWASP ZAP / Nuclei) contra container efêmero antes do merge na `main`. | Manter CodeQL SAST + SonarQube Gate bloqueantes no CI e adicionar suíte DAST automatizada contra container de staging/CI (**`REQ-SEC-32`**). |
| **35** | **Trilha de auditoria imutável** | **Implementado no PostgreSQL (Onda 4 + `DevkitAgentModule` + `AdminModule`):** tabela `"AuditLog"` protegida por trigger SQL `prevent_audit_log_mutation()` (proíbe `UPDATE`/`DELETE`), fora do expurgo de `6h`, com [`AuditTrailService`](../apps/api/src/common/telemetry/audit-trail.service.ts) registrando LGPD (`export`/`delete` pseudonimizado), negações RBAC/MFA, reuso de refresh token (`REFRESH_REUSE_DETECTED`), eventos do Assistente Devkit (`devkit.agent.*`) e leituras/ações administrativas (`admin.*`). | Estender auditoria aos eventos TOTP/Passkey/OAuth/troca de `AccountRole` e considerar replicação externa WORM (ex.: bucket S3 Object Lock) em escala futura. | Manter triggers append-only no PostgreSQL + metadados sanitizados com `trace_id` e expandir eventos auditados conforme novos módulos (**`REQ-SEC-35`**). |

### 9.5. Limitações Arquitetônicas e Casos de Uso Estritamente Proibidos (`#25` / `REQ-SEC-25`)

- **Limitações Arquitetônicas Conhecidas e Aceitas:**
  1. *Modo Degradado sem Redis (`RedisThrottlerStorage`):* opera em *fail-open* controlado caso o Redis caia momentaneamente para preservar disponibilidade de leitura pública, emitindo `REDIS_THROTTLE_DEGRADED`.
  2. *Modo Visitante / Degradação Graciosa:* visitantes operam rascunhos locais no `/personagem` sem persistência no servidor e sem exposição de rotas privadas.
  3. *CSP `style-src` atual:* utiliza `'unsafe-inline'` exclusivamente para estilos até a adoção futura de `ngCspNonce`, sem liberar scripts inline.
  4. *Escopo de IA atual:* a inferência LLM do projeto restringe-se ao módulo administrativo/devkit autenticado [`DevkitAgentModule`](../apps/api/src/modules/devkit-agent/devkit-agent.module.ts) (`/devkit`, via LangGraph + `@covenant/mcp` + Gemini/fallback determinístico offline, sob `devkit:run`, opt-in LGPD e **HITL**); a futura IA das criaturas do combate em tempo real e dos NPCs (`MEL-43` / `MEL-14`) operará de forma determinística no servidor.
- **Casos de Uso Estritamente Proibidos (Política de Uso Aceitável):**
  1. Uso da plataforma ou futura API/IA para coleta automatizada em massa (*scraping* abusivo), enumeração de contas, ataques de força bruta ou tentativa de contornar controles de sessão/CSRF/rate limit.
  2. Submissão de segredos corporativos, dados bancários, documentos civis ou dados sensíveis de terceiros (Art. 5º, II da LGPD) em campos de apelido, perfil ou futuros prompts.
  3. Uso de eventual assistente ou motor de IA para aconselhamento médico, jurídico, financeiro, geração de malware, execução não autorizada de código no host ou produção de discurso de ódio/assédio.
  4. Adulteração de arquivos no storage ou tentativa de enviar conteúdo malicioso fora dos contratos Zod e da conferência SHA-256 validada no servidor.

### 9.6. Matriz de Responsabilidade Compartilhada, Contratos e SLAs (`#27` / `REQ-SEC-27`)

| Parte Envolvida | Responsabilidades de Segurança & Proteção | Garantias / SLAs / Referências |
| :--- | :--- | :--- |
| **Covenant Engine (Aplicação & Time Mantenedor)** | Código-fonte validado (Zod, BFF, CSRF, Argon2id, AES-256-GCM), pipeline DevSecOps (`Gitleaks`, `Trivy`, `npm audit`, `integration-e2e`), gestão de consentimento/exportação/exclusão LGPD, aplicação de TTLs e acionamento dos Playbooks IRP. | Contenção inicial de incidentes críticos (`P1`, ex.: vazamento de chave ou `REFRESH_REUSE_DETECTED` em massa) alvo `<= 1h`; comunicação de incidentes com dados pessoais em prazo legal LGPD (ANPD/titulares); SLOs internos de API e UI conforme [doc 11](11-performance-hardware-gates-e-mobile.md). |
| **Provedores Gerenciados (Cloudflare Pages, Azure Container Apps, Neon, Upstash, Resend, Google OAuth)** | Segurança física dos data centers, isolamento de rede/runtime gerenciado, patches do sistema operacional/engine base, disponibilidade de infraestrutura TLS/mTLS e cumprimento de seus respectivos DPAs/Termos. | Regido pelos contratos, Termos de Serviço e DPAs oficiais de cada operador (planos Free/Student sem SLA financeiro contratual; disponibilidade dependente dos limites de cota de cada plano, mitigada por *stale-fallback* 7d e *health checks*). |
| **Usuário / Jogador** | Guarda das próprias credenciais/dispositivos Passkey/TOTP, uso exclusivo para fins lícitos dentro da Política de Uso Aceitável (`#25`) e não compartilhamento de contas ou tentativas de exploração. | Direitos LGPD garantidos em autoatendimento (`GET /auth/me/export`, `DELETE /auth/me`, gestão de sessões e consentimento de cookies). |

---

## 10. Plano de Execução em Ondas (Roadmap de Blindagem)

```mermaid
flowchart LR
  O1["Onda 1 + Hardening CI/WS: Concluída"] --> O2["Onda 2: /ws/world-sync + CSP"]
  O2 --> O3["Onda 3: Multi-Réplica & Combate (MEL-18/43)"]
  O3 --> O4["Onda 4: Governança, RBAC & IRP"]
  O4 --> O5["Onda 5: Gate Pré-IA (Ativo no Devkit)"]
```

| Onda | Momento de Execução | Entregas Concretas de Segurança | Status |
| :--- | :--- | :--- | :---: |
| **Onda 1 — Blindagem Imediata de Auth, HTTP, WS & CI/CD** | **Entregue (Fases 2A–4A + Hardening Atual)** | Sessão opaca no Redis + `__Host-`/`__Secure-`, `CsrfOriginGuard`, dummy Argon2id, `RedisThrottlerStorage` + throttling por rota, `GETDEL` atômico (OAuth/Passkeys) + `DEL` atômico (OTP), `bodyParser: false` + `64kb` + `413`/`400` no `GlobalExceptionFilter`, CSP + HSTS sem `ws: wss:` no `_headers`, `WorldGateway` com `!origin` bloqueado em prod e cota/IP, redator de logs + `req.path`, expurgo agendado 6h, `api.Dockerfile` sem migrations/CLI no runtime, `deploy.yml` com step pré-deploy único e `ci.yml` com `integration-e2e` (Postgres/Redis/Kafka/S3) + Gitleaks/Trivy/`npm audit` | **Concluída** |
| **Onda 2 — Segurança WebSocket Mutável & Gráficos** | **Entregue no `/ws/world-sync`; Evolução CSP/Redis** | **Implementado:** handshake autenticado por cookie BFF no `/ws/world-sync` (`WorldSocketSessionResolver`), validação Zod `.strict()`, rate limit `20 msg/s` e autoridade de movimento/teleporte no servidor (`WorldSyncService`). **Pendente:** migrar `style-src` para `ngCspNonce` removendo `'unsafe-inline'`, `COOP`/`COEP` (`MEL-28`) e segregação estrita de TTL/`noeviction` no Redis. | **Parcial (`/ws/world-sync` Concluído)** |
| **Onda 3 — Storage Seguro, Multi-Réplica & Combate** | **Parcial (`BooksModule` + OTel Entregues; `MEL-18`/`MEL-43` no Backlog)** | **Implementado:** leitura autenticada de livros com conferência SHA-256 (`BooksModule` / `S3_BUCKET_SAVES`), OpenTelemetry SDK + OTLP exporter e métricas RED/negócio/world-perf. **Pendente:** adapter Redis do Socket.IO (`MEL-18`), combate em tempo real autoritativo no servidor (`MEL-43`/`MEL-14`) e role Postgres sem DDL em produção. | **Parcial** |
| **Onda 4 — Governança de Plataforma, RBAC Granular, WAF/Cofre, DLP, CI/CD & Auditoria** | **Código/CI Entregues; Cloud/Ops Contínuo** | **Implementado em Código/CI:** 1) RBAC granular `@Roles`/`@Scopes` + `RbacGuard` *deny-by-default* em todas as rotas privadas (incluindo `'ops:admin'` e [`AdminMfaGuard`](../apps/api/src/modules/admin/admin-mfa.guard.ts) no `/api/v1/admin/*`) + preservação de `role` no refresh/passkey + rotação de `sid` no MFA (`#2`), `AccountThrottlerGuard` por `accountId` (`#3`), proteção anti-SSRF pós-DNS em Google OAuth/Resend (`#33`) e verificação direita-para-esquerda de proxies no `WorldGateway`; 2) Trilha de auditoria append-only `AuditLog` (trigger SQL bloqueando `UPDATE`/`DELETE`) + `AuditTrailService` em LGPD/RBAC/Refresh reuse/`admin.*` (`#35`) e redação DLP ampliada (JWT/PEM/e-mail) em `StructuredLoggerService` (`#10`); 3) Geração de SBOM CycloneDX (Trivy) e SAST CodeQL no `ci.yml` (`#31`, `#32`). **Pendente em Cloud/Ops:** WAF/DDoS Cloudflare + bloqueio de origem direta (`#28`), cofre centralizado/KMS (`#5`, `#30`), billing alerts EDoS (`#29`), DAST automatizado (`#32`) e alertas/playbooks IRP (`#21`). | **Parcial (Código/CI Concluídos)** |
| **Onda 5 — Gate Pré-IA / Modelos (`DevkitAgentModule`)** | **Runtime Ativo no `DevkitAgentModule`; Cloud/ML Avançado Contínuo** | **Implementado no Código:** autenticação BFF + chave Gemini exclusivamente server-side (`#1`), RBAC `@Scopes('devkit:run')` (`#2`), rate limit `15/min` por usuário (`#3`), logs sem prompts brutos usando `accountHash` SHA-256 (`#4`), scrub pré-modelo de PII/DSN/JWT/segredos (`#6`), filtragem anti-*prompt-injection* (`#7`), DLP + truncamento na saída (`#8`), versionamento de prompt/modelo (`#13`), *Least Agency* com `10` tools MCP Zod + allowlist sem shell arbitrário (`#16`), checkpoint **HITL** `interrupt()` / `Command({ resume })` (`#17`), opt-in LGPD `aiAssistantOptIn` (`#18`), orçamento diário EDoS em Redis Lua `ai:devkit:budget:*` + `AI_MAX_OUTPUT_TOKENS` (`#29`) e auditoria imutável `AuditLog` (`#35`). **Pendente para Evoluções Futuras:** moderação semântica (`#9`), datasets/linhagem (`#11`), monitoramento de *drift* (`#12`), *Red Teaming* periódico (`#14`), avaliação de vieses (`#15`), sandbox efêmero de execução arbitrária caso necessária (`#22`), assinatura criptográfica de respostas (`#24`) e privacidade diferencial (`#26`). | **Parcial (Controles Core Ativos)** |

---

### Checklist Rápido Antes de Cada Commit e Gate Pré-IA

- [ ] Nenhuma rota privada sem autenticação nem query sem filtro `accountId` da sessão no servidor (e escopo/papel RBAC quando aplicável);
- [ ] Todo payload externo (HTTP body, params, query, WebSocket, Kafka, payloads de serviços externos e JSON do Redis) validado por Zod `.safeParse` / `.parse`, com `redirect: 'error'` e proteção anti-SSRF em fetches externos;
- [ ] Nenhum segredo, token JWT, `passwordHash`, `tokenHash`, cookie ou PII em código, logs JSON, eventos públicos ou `localStorage`;
- [ ] Cabeçalhos `CSP`, `CORS`, `Origin`/`Sec-Fetch-Site` e cookies `HttpOnly` validados por testes automatizados E2E;
- [ ] `audit:sonar:local` (`lint` com `eslint-plugin-sonarjs` + `audit:duplication` `0%` + paridade estática TS/HTML/SCSS), `audit:sonar` (SonarCloud `0` issues/`0` hotspots/`0` duplicação), `typecheck`, testes unitários, E2E, `build`, SCA/Trivy/Gitleaks e futuras checagens SAST/DAST aprovados sem violações bloqueantes — aplicando as skills preventivas `sonarqube-clean-code` e `sonarqube-quality-gate` conforme [21 — Qualidade de Código, SonarQube e Regras](21-qualidade-de-codigo-sonarqube-e-regras.md);
- [ ] Se houver qualquer nova integração de terceiro ou módulo de IA/modelo: validar cofre de segredos (`REQ-SEC-30`), revisão de escopos (`REQ-SEC-20`), limites financeiros EDoS (`REQ-SEC-29`), trilha imutável (`REQ-SEC-35`), consentimento (`REQ-SEC-18`), TTL (`REQ-SEC-19`) e 100% dos portões da **Onda 5 (Gate Pré-IA)**.
