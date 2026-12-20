# Combate em Tempo Real no Mundo

> Status: Em design · Atualizado: 2026-12-19 · Camada: Gameplay · Prioridade: P1 · Backlog: `MEL-43` (substitui o `MEL-21`)

## Resumo

Combate de ação em terceira pessoa dentro de `/mundo/explorar`, contra criaturas simuladas pelo servidor. O jogador ataca, defende e esquiva em tempo real; o servidor decide alcance, recarga, stamina, acerto, dano e morte. Não há turnos, tabuleiro nem tela separada de batalha (decisão do responsável em 2026-12-19, ver [loop-principal.md](loop-principal.md)).

## Visão Geral

O jogador anda pelo mundo e vê grupos de criaturas fora da praça. Ao chegar perto, elas o percebem e atacam. Ele clica na criatura para atacar, segura a guarda para reduzir o dano e usa a esquiva (o dash que já existe) para sair do golpe telegrafado. A vida e a stamina do HUD passam a valer de verdade. Ao vencer, ganha XP nas skills que usou. Ao cair, volta à praça mais próxima.

## Fantasia do Jogador

"Leio o golpe do inimigo, saio do caminho na hora certa e respondo. Fico melhor nisso porque pratico, e meu personagem também."

## Regras Detalhadas

### Autoridade e rede

- O cliente só envia **intenção**: `combat:attack` (`targetId`), `combat:guard` (`active`) e `combat:dodge` (direção). Tudo validado com Zod `.strict()` e limitado a `10` eventos/s por socket, à parte do limite de `world:move`.
- O servidor roda um laço de simulação de `10 Hz` (igual a `WORLD_SYNC_LIMITS.CLIENT_SEND_RATE_HZ`) só nas regiões que têm jogador por perto. Em cada passo: move as criaturas, resolve golpes que terminaram de telegrafar, regenera stamina e publica o resultado.
- Eventos do servidor para quem está na região: `combat:creature-state` (posição, vida, estado), `combat:telegraph` (golpe inimigo começando), `combat:hit` (quem acertou quem, dano, crítico, bloqueado), `combat:vitals` (vida e stamina do próprio jogador), `combat:downed` e `combat:respawned`.
- O combate usa o namespace `/ws/world-sync` que já existe, com o mesmo handshake autenticado, a mesma presença por região e a mesma posição autoritativa do jogador. Os handlers ficam numa classe própria (o `WorldSyncGateway` já está perto do limite de linhas).
- Acerto é por geometria simples no servidor (distância planar com `wrappedPlanarDelta` e arco frontal), sem física. O Havok continua só no cliente, para locomoção e visual.

### Estados do jogador

`livre` → `em combate` (deu ou levou dano há menos de `6 s`) → `caído` (vida 0, `3 s`) → `livre` na praça mais próxima.

- **Atacar:** precisa de alvo vivo dentro do alcance e do arco, recarga pronta e stamina suficiente.
- **Guarda:** enquanto ativa, o dano recebido cai pela metade e a stamina é drenada. Sem stamina, a guarda quebra.
- **Esquiva:** é o dash do cliente (`CHIBI_STAMINA.DASH_COST`). O servidor concede uma janela curta de invulnerabilidade e confere a recarga.

### Criaturas (primeiro lote)

| Criatura | Papel | Vida | Poder | Defesa | Alcance | Recarga | Velocidade |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| Saqueador da Bruma | Corpo a corpo, avança | 60 | 14 | 3 | 2 m | 1 600 ms | 4,5 m/s |
| Arqueira do Pântano | À distância, mantém 8 m | 40 | 11 | 1 | 14 m (flecha a 18 m/s) | 2 200 ms | 4,0 m/s |

Os nomes vêm do protótipo de arena e podem mudar. Cada acampamento tem 3 criaturas, em posições determinísticas fora da praça (anel de 300 a 800 m da praça no primeiro lote). Percebem o jogador a `12 m`, desistem a `30 m` do ponto de origem e voltam regenerando. Reaparecem `60 s` depois de mortas.

### Morte e volta

Vida 0 deixa o jogador `caído` por `3 s`; depois ele reaparece na praça (`worldSpawnPosition`) com metade da vida máxima, sem perder itens no MVP. Criaturas que o perseguiam voltam ao acampamento.

## Fórmulas

| Variável | Significado | Faixa no início |
| :--- | :--- | :--- |
| `FIS`, `DES`, `PER` | Atributos Físico, Destreza e Percepção (`CHARACTER_BASE_ATTRIBUTE = 5` + alocação) | 5 a 8 |
| `arma` | Poder base da arma (punhos `4`, arma inicial `10`) | 4 a 10 |
| `armadura` | Defesa de equipamento (sem itens ainda: `0`) | 0 |

- **Poder corpo a corpo:** `P = arma + floor(1,5 × FIS)`
- **Defesa:** `D = armadura + floor(0,5 × FIS)`
- **Dano:** `dano = max(1, floor((P − D) × c))`, com `c = 1,5` no crítico e `1` fora dele. Com guarda: `max(1, ceil(dano / 2))`. Mesma ideia do `combatDamage` do protótipo, com crítico.
- **Recarga do ataque:** `recarga = max(450, round(800 × (1 − 0,015 × (DES − 5)))) ms`
- **Chance de crítico:** `crit = min(0,25; 0,005 × PER)`
- **Vida e stamina máximas:** `computeCharacterDerivedVitals` (já existe).
- **Stamina:** ataque custa `8`; guarda drena `6/s` mais metade do dano evitado; esquiva custa `12`; regenera `15/s` depois de `0,8 s` sem gastar (mesmos números do `CHIBI_STAMINA` atual, que passam para o shared).

**Exemplos nos extremos:**

- **Personagem novo** (`FIS 5`, `DES 5`, `PER 5`, arma `10`, vida `160`): `P = 17`, `D = 2`, recarga `800 ms`, crítico `2,5%`. Contra o Saqueador: `14` por golpe, mata em 5 golpes (cerca de 4 s). O Saqueador tira `12` (`6` com guarda): sem esquivar nem defender, o jogador cai em 14 golpes (cerca de 22 s). Três de uma vez já exigem esquiva.
- **Personagem treinado** (`FIS 40`, `DES 30`, `PER 50`): `P = 70`, recarga `500 ms`, crítico `25%`. Mata o Saqueador num golpe. Por isso as regiões mais longe da praça precisam de criaturas mais fortes (ver Ajustes).
- **Poder abaixo da defesa:** o dano mínimo é `1`, nunca zero nem cura.

## Casos de Borda

- **Latência:** golpes inimigos telegrafam por `500 ms` antes de acertar, para que uma esquiva com ~150 ms de atraso (`REMOTE_INTERPOLATION_DELAY_MS`) ainda funcione. O alcance do ataque do jogador tem tolerância de `0,6 m` porque a criatura se move entre o clique e o servidor.
- **Dois jogadores na mesma criatura:** o servidor aplica os golpes na ordem de chegada; a criatura morre uma vez só, e todos que causaram dano recebem XP.
- **Desconexão em combate:** o personagem fica no mundo por `10 s` e pode ser atingido; depois sai. Ao voltar, vida e stamina vêm do servidor.
- **Mais de uma réplica da API:** cada região tem um dono por vez (lease no Redis com `SET NX PX`, renovado pelo laço). Para os eventos chegarem a jogadores conectados em outra réplica, depende do adapter Redis do Socket.IO (`MEL-18`). Até lá, roda com uma réplica.
- **Teleporte do admin e voo livre:** quem está em voo livre não ataca nem é alvo.
- **Praça:** zona segura; criaturas não entram nem atacam lá dentro (`isInsidePlaza`).
- **Valores extremos:** vida nunca abaixo de `0` nem acima do máximo; stamina idem; eventos com `targetId` desconhecido ou de outra região são ignorados com `combat:sync-error`.

## Dependências

- **Consome:** atributos e vitais (`character-rules.ts`, `character-presets.ts`), progressão (`applySkillTrainingAction` em `character-progression.ts`), mapa e relevo (`wrappedPlanarDelta`, `sampleTerrainHeight`, `dominantBiome`, `isInsidePlaza`, `worldSpawnPosition`), presença e posição autoritativa (`WorldSyncService`), sessão BFF no handshake.
- **É consumido por:** HUD do mundo (vitais), diretor musical (entrar e sair de combate), futuros Itens e Loot, Missões e Construção (`MEL-35`).

## Ajustes

Todos viram constantes tipadas em `@covenant/shared` (`COMBAT_REALTIME` e um catálogo de criaturas).

| Ajuste | Valor | Faixa segura |
| :--- | ---: | :--- |
| Laço do servidor | 10 Hz | 10 a 20 Hz |
| Telegrafia do golpe inimigo | 500 ms | 400 a 800 ms |
| Janela de invulnerabilidade da esquiva | 300 ms | 200 a 400 ms |
| Alcance corpo a corpo / arco | 2,2 m / 100° | 1,8 a 3 m / 80° a 140° |
| Tempo para sair de combate | 6 s | 4 a 10 s |
| Percepção / desistência das criaturas | 12 m / 30 m | 8 a 20 m / 20 a 50 m |
| Volta das criaturas | 60 s | 30 a 180 s |
| Escala por perigo da região | vida e poder × (1 + 0,5 × nível) | nível 0 na praça, sobe com a distância |

## Requisitos de Arte/Áudio/UI

- **HUD:** usa as barras de vida e stamina que já existem; acrescenta barra de vida sobre a criatura, número de dano flutuante e um anel no chão durante a telegrafia (ver `arte-ui-hud-game`).
- **Criaturas:** no MVP, formas estilizadas simples ou modelos CC0 aprovados. Gerar modelos no Tripo só com prévia 2D e OK escrito para o lote (regra do pipeline de assets).
- **Animação:** ataque, golpe recebido, guarda, queda. Coordenar com a frente que mexe na animação do personagem.
- **Áudio:** entrar em combate puxa a trilha de batalha do `GameAudioDirectorStore`; sair volta à exploração.
- **Controles (provisório):** clique esquerdo numa criatura ataca (no chão continua movendo, como hoje); segurar `Q` faz guarda (fora do voo livre); esquiva é o dash atual; no toque, botões de ataque e guarda ao lado do direcional.

## Critérios de Aceite

- **Dado** um jogador perto de um acampamento, **quando** entra no raio de percepção, **então** as criaturas vão até ele e telegrafam o golpe antes de acertar (teste do laço no servidor).
- **Dado** um ataque com o alvo fora do alcance ou com recarga pendente, **quando** o servidor recebe a intenção, **então** recusa sem aplicar dano (unitário das regras e do gateway).
- **Dado** guarda ativa, **quando** um golpe acerta, **então** o dano é a metade arredondada para cima, mínimo 1, e a stamina cai (unitário).
- **Dado** esquiva dentro da janela, **quando** o golpe telegrafado termina, **então** o jogador não recebe dano (unitário).
- **Dado** vida 0, **quando** passam 3 s, **então** o jogador reaparece na praça com metade da vida (gateway e E2E).
- **Dado** a criatura morta, **quando** o servidor confirma, **então** quem causou dano ganha XP nas skills usadas (unitário com `applySkillTrainingAction`).
- **Visual:** luta contra um acampamento em `1440×900` e `375×812` sem erro de console e sem queda abaixo das metas do `PerfHUD`.

## Plano de Implementação

### O que fica e o que sai do protótipo de turnos (`MEL-21`)

- **Fica (reaproveitado ou adaptado):** a ideia do `combatDamage` (ataque menos defesa, guarda pela metade, mínimo 1), o padrão de estado no Redis com TTL e validação pelo schema ao ler, o script Lua contra corrida do #112, o throttle por conta, a IA "aproxima e ataca" dos inimigos, os nomes dos inimigos e as trilhas de batalha.
- **Sai, na última fase:** o tabuleiro 6×4, o ciclo de turnos e o limite de 30 turnos (`combat-rules.ts` e os tipos de turno em `combat.schemas.ts`), o `CombatModule` REST e suas três rotas, a feature `combat-arena` e a rota `/combate/arena`, o E2E `combat-arena.e2e.ts` e o BFF falso de combate, e o texto "Validação de turnos" da página em construção.

### Fases (cada uma um PR)

1. **Regras puras no shared.** `COMBAT_REALTIME`, catálogo das duas criaturas, funções de dano, crítico, recarga, stamina, alcance e arco, telegrafia e esquiva, e os schemas Zod das intenções e dos eventos. Só testes Vitest, sem rede. As constantes de stamina do dash passam a viver no shared.
2. **Servidor.** Handlers de combate no `/ws/world-sync`, laço de simulação por região com dono no Redis, vitais quentes no Redis com gravação agrupada no Postgres ao sair de combate (para não pesar no consumo do Neon do `MEL-42`), XP de skill no fim da luta. Testes Jest das regras de servidor e do gateway.
3. **Cliente.** Criaturas na cena (formas simples no começo), entrada de ataque, guarda e esquiva, anel de telegrafia, barras de vida, dano flutuante, troca de trilha, botões de toque. Specs e Playwright; a comparação visual roda no PC do responsável.
4. **Loop fechado e limpeza.** Morte e volta à praça ponta a ponta, E2E da luta inteira, remoção do protótipo de turnos e atualização de `README.md` e `docs/14`.
5. **Depois do MVP (GDDs próprios):** itens e loot, escala por perigo da região, mais criaturas por bioma, PvP opt-in se o responsável quiser.

## Questões em Aberto

- **Provisório:** controles (clique na criatura, `Q` para guarda, dash para esquiva). Confirmar com o responsável antes da fase 3.
- **Provisório:** sem perda de itens ao morrer no MVP.
- Modelos das criaturas: formas simples, pack CC0 ou lote no Tripo (precisa de prévia e OK de créditos)?
- Frequência de gravação da vida no Postgres: só ao sair de combate, ou também a cada N segundos?
- PvP: existe? Se sim, opt-in por duelo ou por zona?
- Linha de visão: flechas e magias param em troncos, rochas e construções? Proposta em [colisao-e-fisica.md](colisao-e-fisica.md) §6.
