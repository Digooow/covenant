# Raridade e Qualidade

> Status: Aprovado (código pendente, `MEL-48`) · Atualizado: 2026-12-20 · Camada: Economia e Mundo · Prioridade: Alta

## Resumo

Sistema único de raridade para tudo que o mundo oferece: plantas, árvores, minérios, peixes, materiais, fauna e criaturas. Separa duas ideias: **raridade** (quão difícil é encontrar a fonte) e **qualidade** (quão bom é o material que sai da coleta). Uma árvore rara entrega madeira de qualidade melhor; um coletor mais treinado tira mais e melhor da mesma fonte.

## Visão Geral

O jogador vê, ao se aproximar, que um carvalho tem um brilho âmbar leve: é ultra raro. Ele corta e recebe "Madeira de carvalho antigo, qualidade 74". Um amigo com a lifeskill de lenhador mais alta tiraria mais toras e de qualidade um pouco maior da mesma árvore. Longe da praça e na mata velha, fontes raras aparecem com mais frequência, mas as criaturas são mais fortes.

## Fantasia do Jogador

"Vale a pena explorar longe e conhecer o mundo: lá estão as coisas raras. E eu fico melhor em extrair o máximo delas."

## Regras Detalhadas

### 1. Níveis de raridade

| Nível | Chance base | Cor (ATLAS) | Sinal no mundo | Faixa de qualidade do material |
| :--- | ---: | :--- | :--- | :--- |
| Comum | 70% | pedra 3 / linho 3 | nenhum | 1 a 30 |
| Incomum | 22% | folha 3 | variação de forma ou cor mais viva | 20 a 50 |
| Raro | 6,5% | safira 3 | partículas leves de perto (até 15 m) | 40 a 70 |
| Ultra raro | 1,4% | arcano 3 | brilho suave visível a 40 m | 60 a 85 |
| Lendário | 0,1% | âmbar 4 / ouro-sagrado | brilho e som próprios visíveis a 80 m; aviso no HUD ao chegar perto | 80 a 100 |
| Único | fixo, não sorteado | rubi 3 | marco no mapa | 100, com propriedade especial |

- **Único** não é sorteado: são marcos colocados pelo gerador (uma árvore ancestral por região, um veio de minério de cristal de mana no fundo de uma caverna). Há um por região e ele volta a ficar disponível num ciclo longo.
- As cores seguem a paleta ATLAS e o estilo do doc 30; o sinal no mundo é sutil para não poluir a tela (o doc 30 §2 proíbe contorno em props de cenário; o brilho é o substituto).

### 2. Onde a raridade se aplica

| Tipo | Exemplos por nível |
| :--- | :--- |
| Árvores | comum: carvalho adulto; incomum: carvalho velho; raro: carvalho de cerne escuro; ultra raro: carvalho antigo; lendário: carvalho dourado (folhas âmbar o ano todo); único: árvore ancestral |
| Plantas e ervas | comum: samambaia, capim; incomum: erva medicinal; raro: orquídea de sombra; ultra raro: flor da lua (só abre à noite); lendário: flor de cristal |
| Cogumelos | comum: cogumelo pardo; incomum: orelha-de-pau; raro: cogumelo de anel de fadas; ultra raro: cogumelo luminoso; lendário: cogumelo ancestral |
| Minérios | comum: pedra, cobre, estanho; incomum: ferro; raro: prata, ouro; ultra raro: mithril de fantasia, gema; lendário: minério estelar |
| Peixes | comum: lambari; incomum: tilápia, truta; raro: dourado; ultra raro: peixe-dragão; lendário: peixe ancestral |
| Fauna de caça | comum: coelho, veado; incomum: veado-galheiro; raro: javali de presas de marfim; ultra raro: cervo branco; lendário: cervo de chifres de luz |
| Criaturas hostis | comum: membro do acampamento; incomum: veterano; raro: líder; ultra raro: chefe do bioma; lendário: chefe de mundo (evento) |

Os nomes são exemplos de papel e podem mudar; a lista de cada bioma fica nas tabelas de [biomas-e-ecologia.md](biomas-e-ecologia.md).

### 3. Como a raridade é sorteada no gerador

- O gerador (função pura) decide **onde** existe um ponto de coleta. O **servidor** decide a raridade, com um sal secreto que não vai para o cliente. Assim ninguém consegue ler o código do jogo e calcular onde nascem os lendários.
- O sorteio usa a **chance base** do nível, ajustada por fatores do local: perigo da região (distância da praça), idade da mata, afinidade com o bioma, profundidade (minérios em paredões e cavernas) e eventos do mundo (chuva, lua cheia, tempestade).
- **A raridade não depende de quem olha.** O mundo é compartilhado: todos veem o mesmo ponto com a mesma raridade. A habilidade do jogador muda o que ele **extrai** (quantidade e qualidade) e a distância em que ele **percebe** o sinal, não o que existe.
- Cada ponto tem uma **época**: quando volta a ficar disponível, ganha época nova e a raridade é sorteada de novo. Um ponto raro hoje pode ser comum amanhã.
- O estado (disponível, coletado, hora de volta, raridade da época) fica no Redis por região; o cliente recebe pelo `/ws/world-sync` quando entra na região.

### 4. Qualidade do material

- Todo material coletado sai com **qualidade de 1 a 100**, sorteada dentro da faixa do nível da fonte e empurrada pela habilidade e pela ferramenta.
- A qualidade passa adiante nas receitas (refino, forja, alquimia, culinária): itens feitos com material melhor têm atributos melhores e mais durabilidade. A regra está em [criacao-e-receitas.md](criacao-e-receitas.md).
- Na interface, a qualidade aparece como número e como faixa: **Bruto** (1 a 20), **Bom** (21 a 40), **Fino** (41 a 60), **Excelente** (61 a 80), **Primoroso** (81 a 99), **Perfeito** (100).

### 5. Quantidade e volta

| Nível | Quantidade base por coleta | Tempo de volta |
| :--- | :--- | :--- |
| Comum | 3 a 5 | 2 a 5 min |
| Incomum | 2 a 4 | 5 a 10 min |
| Raro | 1 a 3 | 15 a 30 min |
| Ultra raro | 1 a 2 | 1 a 3 h |
| Lendário | 1 | 12 a 24 h |
| Único | 1 a cada participante | ciclo de 7 dias |

Árvores grandes dão mais toras: a quantidade de madeira multiplica pelo diâmetro do tronco ([escala-real-da-natureza.md](escala-real-da-natureza.md), fórmula do DAP).

### 6. Criaturas e raridade

- Um acampamento comum tem membros comuns e, com chance pela tabela, um veterano ou um líder.
- O nível da criatura multiplica vida e poder pela regra de perigo do [combate em tempo real](combate-em-tempo-real.md) (`vida e poder × (1 + 0,5 × nível)`); a raridade soma por cima: incomum ×1,3, raro ×1,8, ultra raro ×3 (chefe), lendário ×8 (chefe de mundo, para grupo).
- Criatura mais rara deixa materiais de raridade igual ou um nível abaixo, com a mesma regra de qualidade.

## Fórmulas

| Variável | Significado | Unidade | Faixa |
| :--- | :--- | :--- | :--- |
| `p_t` | chance base do nível `t` (tabela §1) | razão | 0,001 a 0,70 |
| `r_t` | posição do nível: comum 0, incomum 1, raro 2, ultra raro 3, lendário 4 | — | 0 a 4 |
| `d` | nível de perigo da região | — | 0 (praça) a 6 |
| `v` | idade da mata ou profundidade normalizada | razão | 0 a 1 |
| `b` | afinidade da espécie com o bioma | razão | 0,5 a 1,5 |
| `S` | posto da lifeskill usada | posto | 0 a 100 |
| `f` | bônus da ferramenta | pontos | 0 a 15 |
| `[q_min, q_max]` | faixa de qualidade do nível (§1) | pontos | 1 a 100 |

- **Peso do nível:** `w_t = p_t × (1 + 0,25 × d × r_t) × (1 + 0,5 × v × r_t) × b^r_t`
- **Chance final:** `P_t = w_t / Σ w`
- **Qualidade:** `q = clamp(1; 100; q_min + u × (q_max − q_min) + 0,15 × S + f)`, com `u` sorteado de 0 a 1 no servidor
- **Quantidade:** `n = floor(n_base × (1 + 0,01 × S))`, mínimo 1

**Exemplos nos extremos:**

- **Perto da praça** (`d = 0`, `v = 0`, `b = 1`): as chances ficam iguais às da tabela; lendário 0,1%.
- **Longe, mata velha** (`d = 6`, `v = 1`, `b = 1`): fatores por nível: comum 1; incomum 2,5 × 1,5 = 3,75; raro 4 × 2 = 8; ultra raro 5,5 × 2,5 = 13,75; lendário 7 × 3 = 21. Pesos: 0,70 / 0,825 / 0,52 / 0,1925 / 0,021, soma 2,2585. Chances: comum 31%, incomum 36,5%, raro 23%, ultra raro 8,5%, lendário 0,93%.
- **Qualidade de um iniciante** (`S = 0`, `f = 0`) num ultra raro com `u = 0`: `q = 60`. **Mestre** (`S = 100`, `f = 15`) no mesmo ponto com `u = 1`: `q = clamp(85 + 15 + 15) = 100`.
- **Qualidade de um mestre num comum** com `u = 1`: `q = 30 + 15 + 15 = 60`. Um mestre tira material "Fino" até de fonte comum, mas nunca "Primoroso"; para isso precisa de fonte rara.

## Casos de Borda

- **Dois jogadores no mesmo ponto:** o servidor aplica a primeira coleta que chegar; o segundo recebe "já coletado". Para únicos e lendários de grupo, todos que participaram nos últimos 60 s recebem sua parte.
- **Desconexão no meio da coleta:** a coleta só conta quando o servidor confirma o fim da ação; nada é perdido nem duplicado.
- **Tentativa de coletar um ponto que o cliente inventou:** o servidor confere se o ponto existe pela mesma função do gerador e recusa ids desconhecidos.
- **Raridade vista antes do servidor mandar:** o cliente não tem o sal; até receber o estado, mostra o ponto como comum (sem sinal).
- **Muitos lendários num lugar por acaso:** limite de no máximo 1 lendário e 3 ultra raros ativos por região de ~1 km² por vez (o excedente vira um nível abaixo).

## Dependências

- **Consome:** pontos de coleta do [gerador procedural](gerador-procedural-do-mundo.md), raridade base das espécies em [biomas-e-ecologia.md](biomas-e-ecologia.md), perigo da região do [loop principal](loop-principal.md), escala por perigo do [combate em tempo real](combate-em-tempo-real.md).
- **É consumido por:** [lifeskills-e-coleta.md](lifeskills-e-coleta.md), [itens e inventário](itens-e-inventario.md), [criação e receitas](criacao-e-receitas.md), economia e comércio (a escrever).

## Ajustes

Constantes em `@covenant/shared` (proposta: `RARITY_TIERS`, `RARITY_ROLL`, `MATERIAL_QUALITY`).

| Ajuste | Valor | Faixa segura |
| :--- | ---: | :--- |
| Chances base | 70 / 22 / 6,5 / 1,4 / 0,1% | lendário de 0,05% a 0,3% |
| Peso do perigo por nível | 0,25 | 0,1 a 0,4 |
| Peso da idade da mata por nível | 0,5 | 0,2 a 0,8 |
| Peso da habilidade na qualidade | 0,15 por posto | 0,1 a 0,2 |
| Bônus máximo de ferramenta | 15 | 5 a 20 |
| Teto de lendários por km² | 1 | 1 a 2 |
| Teto de ultra raros por km² | 3 | 2 a 6 |
| Janela de participação em único | 60 s | 30 a 120 s |

## Requisitos de Arte/Áudio/UI

- Efeitos de brilho e partículas por nível, leves e que respeitem `prefers-reduced-motion` (só a cor, sem pulsar).
- Ícone e moldura do item com a cor do nível; número e faixa de qualidade na dica do item (ver `arte-ui-hud-game`).
- Som curto ao chegar perto de lendário e ao coletar ultra raro ou mais.
- Cor nunca é o único sinal: o nome do nível aparece em texto (acessibilidade).

## Critérios de Aceite

- **Dado** `d = 0` e `v = 0`, **quando** se sorteia 1 milhão de pontos, **então** as frequências ficam a menos de 0,2 ponto percentual das chances base (unitário estatístico).
- **Dado** o exemplo `d = 6`, `v = 1`, **quando** se calcula `P_t`, **então** bate com a tabela acima (unitário).
- **Dado** um jogador que coleta, **quando** o servidor confirma, **então** a qualidade fica dentro de `[q_min, q_max]` mais os bônus e nunca passa de 100 (unitário).
- **Dado** um ponto já coletado, **quando** outro jogador tenta coletar, **então** recebe recusa e nada muda no inventário (teste do gateway).
- **Dado** o cliente, **quando** se inspeciona o código e os dados enviados antes da região carregar, **então** não há como saber a raridade dos pontos (revisão de segurança).

## Questões em Aberto

- **Decidido em 2026-12-19 (responsável aprovou as recomendações):** níveis comum, incomum, raro, ultra raro, lendário e único (fixo).
- **Decidido em 2026-12-19 (responsável aprovou as recomendações):** a raridade se re-sorteia a cada volta do ponto (nova época).
- **Decidido em 2026-12-19 (responsável aprovou as recomendações):** qualidade de 1 a 100 com seis faixas de nome.
