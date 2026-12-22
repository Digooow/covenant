# Mundo Vivo: Incoerências, Impacto e Backend

> Status: Aprovado · Atualizado: 2026-12-20 · Camada: Mundo, Economia · Prioridade: Alta

## Resumo

Fecha o pacote de design do mundo vivo ([escala](escala-real-da-natureza.md), [biomas](biomas-e-ecologia.md), [gerador](gerador-procedural-do-mundo.md), [raridade](raridade-e-qualidade.md) e [lifeskills](lifeskills-e-coleta.md)). Lista as incoerências encontradas entre docs e código, o que o design novo muda no que já existe, a ordem sugerida de implementação e as entidades e regras de negócio que o backend vai precisar. Segue a ordem do responsável de 2026-12-19: primeiro documentar e alinhar as ideias, depois backend, regras de negócio e código, e os modelos 3D só no fim.

## 1. Incoerências encontradas (2026-12-19)

| # | Onde | O que diz | O que é verdade | Proposta |
| :---: | :--- | :--- | :--- | :--- |
| 1 | `docs/design-de-jogo/00-indice-de-sistemas.md` | aponta para `combate-em-tempo-real.md` | o PR #124 foi mesclado no ramo do #123 depois que o #123 já tinha entrado na `main`; o arquivo não está na `main` | abrir um PR que traga `combate-em-tempo-real.md` do ramo `docs/combate-tempo-real-e-loop` para a `main` (fora deste PR para não misturar frentes) |
| 2 | skill `jogo-design-sistema` e agente `designer-de-jogo` | mundo é "esfera sem borda de hexágonos que cresce com os jogadores" | o código e o catálogo usam um mapa periódico fixo de ~10 × 10 km (`ATLAS_LAYOUT`) | decisão do responsável: manter o mapa periódico (recomendado até haver muitos jogadores) e corrigir a skill, ou registrar a esfera como meta futura |
| 3 | [doc 30 §6](../30-guia-de-estilo-do-mundo.md) | árvore de copa larga 6 a 10 m, pinheiro 8 a 12 m | árvores reais de dossel têm 16 a 30 m e emergentes passam de 30 m | adotar as alturas de [escala-real-da-natureza.md](escala-real-da-natureza.md) quando aprovadas; nota já adicionada no doc 30 |
| 4 | `atlas-palette.json` e addon do Blender | maior classe de tamanho é Colossal, até 7,75 m | árvores reais passam muito disso | criar a classe Titânica (até 45 m) |
| 5 | [doc 32](../32-lote-vegetacao-tripo.md) e `scripts/tripo/lote-vegetacao-v2.json` | alturas de 7 a 11 m para abeto, faia e pinheiro jovem | não combinam com a escala real | revisar alturas do lote antes de gerar; o lote inteiro fica para o fim (ordem do responsável); nota já adicionada no doc 32 |
| 6 | `world-nature-kit.catalog.ts` x doc 30 §8.5 | doc diz "alturas das árvores calibradas de 6,4 a 10,4 m" | correto, mas é a origem do "mundo de brinquedo"; o modelo reserva tem 3 a 5 m | corrigir no PR de escala (código) |
| 7 | `character-skill-catalog.ts` | profissões de extração: mineração, lenhador, cultivo, pesca, caça | o responsável pediu coleta de plantas, seiva e cogumelos | adicionar `foraging` (Coleta & Herbalismo) |
| 8 | [catálogo de relevo](catalogo-de-relevo-e-estruturas.md) §1.1 | "Nada de um bioma aparece no meio de outro" e borda estreita | o design novo quer transições largas (ecótonos) para plantas e mata ciliar atravessando biomas | manter a regra para a textura do chão e liberar transição de 60 m para plantas; nota adicionada no catálogo |
| 9 | doc 32 §4 e catálogo | deserto sem nenhuma planta (decisão anterior) | desertos reais têm arbustos espaçados e cactos | decisão do responsável ([biomas-e-ecologia.md](biomas-e-ecologia.md), Questões em Aberto) |
| 10 | [loop principal](loop-principal.md) | itens, inventário e loot "a definir" | raridade, qualidade e coleta dependem deles | escrever o GDD de itens e inventário logo depois deste pacote |
| 11 | `docs/00-fila-prioritaria-melhorias.md` | não há item para mundo vivo, coleta ou raridade | este pacote cria esse trabalho | abrir itens novos na fila (sugestão na seção 3) |

### 1.1. Situação em 2026-12-20

| # | Situação |
| :---: | :--- |
| 1 | Resolvida: `combate-em-tempo-real.md` entrou na `main` pelo PR #127 |
| 2 | Resolvida: mapa periódico mantido; skill `jogo-design-sistema` (`.agents` e `.claude`) e agente `designer-de-jogo` corrigidos |
| 3 | Resolvida nos docs: doc 30 §6 mostra "hoje no código" e "meta aprovada"; código pendente (`MEL-44`) |
| 4 | Pendente (código): classe Titânica no `atlas-palette.json` e no addon, junto com o `MEL-44` |
| 5 | Resolvida nos docs: nota no doc 32; o lote continua para o fim |
| 6 | Pendente (código): `MEL-44` |
| 7 | Pendente (código): skill `foraging`, junto com os dados no shared |
| 8 | Resolvida nos docs: nota no catálogo |
| 9 | Resolvida nos docs: deserto com arbustos e cactos aprovado; código pendente (`MEL-45`) |
| 10 | Resolvida: [itens-e-inventario.md](itens-e-inventario.md) e [criacao-e-receitas.md](criacao-e-receitas.md) escritos |
| 11 | Resolvida: `MEL-44` a `MEL-48` na fila |
| 12 | **Nova:** o progresso de skills (`applySkillTrainingAction`, `CharacterTrainingState`) só existe no cliente (Estúdio); a API não salva posto nem XP por skill, mas o combate e a coleta pedem XP aplicado no servidor. Proposta: tabela `CharacterSkill` (§4.3) no `MEL-46` |

## 2. O que o design muda no que existe

| Área | Hoje | Depois |
| :--- | :--- | :--- |
| Escala das árvores | 5,6 a 13,7 m, fixa por modelo | 16 a 30 m no dossel, emergentes até 45 m, altura por espécie e idade |
| Densidade da floresta | ~860 árvores/ha | 150 a 350 de dossel + sub-bosque fino |
| Colisão | cilindro fixo 0,28 × 2,2 m | raio pelo DAP |
| Alcance das árvores | some a 120 a 185 m | impostores até 400 m |
| Ecologia | `BIOME_ECOLOGY` por hexágono, poucas peças | tabelas por espécie e camada com adequação e dependências |
| Água | só mar raso | rios, lagos, nascentes, mata ciliar |
| Plano de vegetação do Tripo (doc 32, PRs #94 e #106) | lote de 27 itens com alturas antigas | vira o lote único do fim, com a lista de espécies das tabelas de bioma e alturas reais; nenhum crédito gasto até lá |
| Kit de natureza (`world-nature-kit.view.ts`) | 14 árvores Tripo + CC0 | as 14 árvores continuam (escala nova); CC0 sai quando o lote final chegar |
| Personagem | sem inventário de materiais | inventário, ferramentas, XP de lifeskill |

## 3. Ordem sugerida de implementação

Cada passo é um PR pequeno. Os passos 1 a 3 são só documentação e dados; os de código seguem a regra da nuvem (só código e checagem rápida) com a validação visual e de desempenho na versão local.

1. **Feito (2026-12-19):** decisões do responsável (seção 5). Falta a revisão do pacote com a skill `jogo-revisao-design` numa sessão nova.
2. **Feito (2026-12-20):** [itens e inventário](itens-e-inventario.md) e [criação e receitas](criacao-e-receitas.md).
3. **Dados no shared:** `FLORA_SPECIES`, `BIOME_FLORA`, `BIOME_FAUNA`, `RARITY_TIERS`, `MATERIALS`, `TOOL_TIERS`, skill `foraging`, com testes Vitest dos exemplos de fórmula.
4. **Escala (código, cliente):** altura por espécie e idade, densidade nova, colisão pelo DAP, modelo reserva com altura real, impostores. Antes e depois no `PerfHUD` na versão local.
5. **Gerador (shared):** campos explícitos, hidrologia, ladrilhos de Poisson, camadas e dependências, restos de madeira. Conflita com quem mexe em `world-chunk-streamer.ts` e `world-scenery.model.ts`: fazer depois das frentes de neblina e grama.
6. **Backend de pontos de coleta e inventário:** entidades da seção 4, eventos `gather:*` e `resource:state` no `/ws/world-sync`, junto ou depois da fase 2 do combate (mesmo laço por região e mesmo lease no Redis).
7. **Cliente de coleta:** interação, barra de ação, sinais de raridade, HUD de material.
8. **Lote de modelos no fim:** prévias 2D, OK de créditos, Tripo, LODs (doc 30 §9).

Itens na fila (`docs/00-fila-prioritaria-melhorias.md`): `MEL-44` escala real da natureza; `MEL-45` gerador procedural v2 (hidrologia e camadas); `MEL-46` itens, inventário, materiais e skills salvas; `MEL-47` coleta e lifeskills de extração; `MEL-48` raridade e qualidade; criação entra no `MEL-46` (estações e receitas) logo depois do inventário.

## 4. Entidades e regras de negócio para o backend

### 4.1. Dados estáticos (em `@covenant/shared`, versionados, sem tabela no banco)

| Entidade | Campos principais | Observação |
| :--- | :--- | :--- |
| `FloraSpecies` | id, camada, faixa de altura, cor, adequação, raridade base, regra de colheita | fonte: tabelas de bioma |
| `FaunaSpecies` | id, bioma, papel (ambiente, caça, hostil), raridade, materiais | hostis ligam ao catálogo de criaturas do combate |
| `MaterialDef` | id, nome, categoria (madeira, minério, erva, fibra, peixe, couro...), raridade, peso, pilha máxima, lifeskill de origem | — |
| `RarityTier` | id, chance base, cor, faixa de qualidade, quantidade, tempo de volta | [raridade-e-qualidade.md](raridade-e-qualidade.md) |
| `ToolDef` | id, tipo (machado, picareta...), nível, bônus de qualidade, durabilidade | sai da ferraria |
| `HarvestTable` | fonte (espécie ou tipo de ponto) → material, quantidade base, lifeskill, ferramenta mínima, tempo base | — |
| `GeneratorVersion` | versão do gerador e dos dados | cliente e servidor precisam bater |

### 4.2. Estado quente (Redis, por região, com TTL)

| Chave | Conteúdo | Regra |
| :--- | :--- | :--- |
| `resource:{região}:{nodeId}` | disponível ou coletado, época, raridade da época, hora de volta, trava de quem está coletando | criada só quando o ponto é coletado ou observado; expira na volta |
| `gather:{personagemId}` | ação em andamento (ponto, início, fim previsto) | um por personagem; some ao terminar ou cancelar |
| `region:owner:{região}` | dono da região (lease `SET NX PX`) | o mesmo do combate |
| sal secreto da raridade | segredo de ambiente (`RARITY_SALT`) | nunca vai para o cliente nem para log |

### 4.3. Tabelas novas no Postgres (proposta)

| Tabela | Campos | Por quê |
| :--- | :--- | :--- |
| `CharacterSkill` | characterId, skillId, posto, xp, atualizado em | hoje o personagem guarda só `totalSkillMilestones`; lifeskills precisam de posto por skill. Conferir se o estado de treino já é salvo em outro lugar antes de criar |
| `InventoryItem` | id, characterId, materialId ou itemDefId, quantidade, qualidade, durabilidade, slot, criado em | inventário e hotbar |
| `ItemInstance` (só para itens criados únicos) | id, defId, qualidade, criador, atributos | assinatura do artesão (o catálogo de skills já fala em "itens assinados") |
| `HarvestLog` (opcional, amostrado) | characterId, nodeId, raridade, qualidade, hora | antitrapaça e painel admin; gravar em lote, nunca uma linha por coleta em tempo real |

Gravações no Postgres agrupadas (ao sair da região, a cada N minutos ou ao fechar o jogo), por causa do consumo do Neon do `MEL-42`. A coleta em si vive no Redis.

### 4.4. Regras de negócio (todas no servidor)

1. Um ponto de coleta só existe se a função do gerador, com a versão atual, disser que existe.
2. A raridade de um ponto é sorteada no servidor com o sal secreto e a época; o cliente nunca a calcula.
3. Coletar exige: ponto disponível, distância de até 2,5 m pela posição autoritativa, ferramenta do tipo e nível certos, stamina suficiente, inventário com espaço, personagem livre ou em combate (não caído, não em voo livre).
4. A coleta só conta no fim da ação; dano, movimento ou distância cancelam sem gastar o ponto.
5. Quantidade e qualidade seguem as fórmulas de raridade e qualidade; qualidade fica de 1 a 100.
6. XP de lifeskill e de atributos usa `applySkillTrainingAction` com o peso da coleta.
7. Um ponto coletado volta no tempo do nível e ganha nova época (nova raridade).
8. Tetos por região: no máximo 1 lendário e 3 ultra raros ativos por km².
9. Limite de 2 ações de coleta por segundo por socket; ids desconhecidos geram erro e contam para o limite.
10. Material de criatura: quem causou dano participa do loot (regra do loop principal).
11. Inventário: pilha máxima por material, peso máximo por personagem (a definir no GDD de itens).
12. Toda mudança de inventário grava também um `OutboxEvent` na mesma transação, como manda o padrão do projeto, para auditoria e eventos.

### 4.5. Contratos (Zod `.strict()` no shared)

- Intenções do cliente: `gather:start` (`nodeId`), `gather:cancel`.
- Eventos do servidor: `gather:progress`, `gather:done` (`materialId`, `quantity`, `quality`, `skillGains`), `gather:cancelled` (`reason`), `resource:state` (lista de pontos da região com estado e raridade visível), `resource:sync-error`.
- REST (BFF): `GET /characters/:id/inventory`, `GET /characters/:id/skills` (lifeskills), ambos com a sessão atual e RBAC do dono.

## 5. Decisões do responsável (aprovadas em 2026-12-19)

| Decisão | Decidido |
| :--- | :--- |
| Lista final de biomas da fase 1 | os 10 atuais + mata ciliar como faixa; fase 2: araucária, costa, selva, frio |
| Alturas reais ou reduzidas | reais; multiplicador global só se o desempenho não segurar |
| Níveis de raridade | comum, incomum, raro, ultra raro, lendário + único (fixo) |
| Raridade re-sorteada a cada volta do ponto | sim |
| Lifeskills da primeira versão | lenhador, mineração, coleta e herbalismo (nova), pesca, caça; cultivo com o `MEL-35` |
| Estações do mundo | sim, pelo calendário real de cada hemisfério (mudado em 2026-12-22, [estacoes-e-duracao-real.md](estacoes-e-duracao-real.md)) |
| Deserto com plantas | sim, arbustos espaçados e cactos |
| Mundo periódico ou esfera | manter o mapa periódico agora |
| Questões menores dos GDDs (hidrologia em arquivo, só a pesca com minijogo, seiva na coleta, qualidade de 1 a 100) | seguem as recomendações |

## Fórmulas

Este documento não define números próprios. As fórmulas estão nos GDDs do pacote.

## Critérios de Aceite

- **Dado** o pacote de docs do mundo vivo, **quando** revisado com `jogo-revisao-design`, **então** não há contradição entre os cinco GDDs, o loop principal e o combate em tempo real.
- **Dado** as incoerências da seção 1, **quando** cada uma é resolvida, **então** a linha correspondente é atualizada aqui com o PR que resolveu.

## Questões em Aberto

- Revisão do pacote com `jogo-revisao-design` numa sessão nova.
- Economia e comércio entre jogadores: GDD a escrever.
