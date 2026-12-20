# Lifeskills e Coleta

> Status: Aprovado (código pendente, `MEL-47`) · Atualizado: 2026-12-20 · Camada: Gameplay · Prioridade: P1

## Resumo

As lifeskills são as atividades de vida no mundo: lenhador, mineração, coleta de plantas e cogumelos, pesca, caça, cultivo e as de transformação (refino, ferraria, alquimia, culinária, engenharia). Elas usam a árvore de skills que já existe em `character-skill-catalog.ts` (pilar `professions`), sobem pelo uso como o resto do personagem e se ligam diretamente aos elementos dos biomas e ao sistema de raridade.

## Visão Geral

O jogador vê um carvalho velho e pode cortá-lo com o machado; vê um veio de ferro no paredão e usa a picareta; agacha perto de um tronco podre e colhe cogumelos; joga a linha no rio. Cada ação leva alguns segundos, gasta stamina, pode ser interrompida por uma criatura e dá material com qualidade. Quanto mais ele pratica, mais rápido, mais farto e melhor fica o que ele tira.

## Fantasia do Jogador

"Eu vivo do mundo. Sei onde achar a madeira boa e o minério raro, e meu personagem fica melhor nisso porque eu faço isso."

## Regras Detalhadas

### 1. Lifeskills e onde estão na árvore atual

| Lifeskill | Id no catálogo | O que coleta ou faz | Fontes no bioma | Ferramenta |
| :--- | :--- | :--- | :--- | :--- |
| Lenhador | `woodcutting` (existe) | toras, galhos, casca; madeira de cerne nas raras | árvores de dossel e emergentes, árvores mortas, troncos caídos | machado |
| Mineração | `mining` (existe) | pedra, minério, gemas, argila, areia, obsidiana, enxofre | rochas, rochedos, paredões, veios, leitos de rio, crateras | picareta, pá |
| Coleta e herbalismo | **`foraging` (novo)** | ervas, flores, frutos, sementes, cogumelos, musgo, fibras, seiva e resina (sangria de árvores) | herbáceas, arbustos, fungos, musgo, árvores vivas para seiva | faca de coleta, foice, balde de seiva |
| Pesca | `fishing` (existe) | peixes, crustáceos, algas, itens perdidos | rios, lagos, mar raso, mangue, brejo | vara, rede, armadilha |
| Caça e esfola | `hunting` (existe) | carne, couro, pele, chifres, penas, ossos | fauna de caça de cada bioma | arco, faca de esfola, armadilha |
| Cultivo | `farming` (existe) | plantar sementes coletadas, colher | terra preparada perto de casa (`MEL-35`) | enxada, regador |
| Refino | `refining` (existe) | tábuas, lingotes, couro curtido, tecido, carvão | materiais brutos | serraria, fornalha, curtume, tear |
| Ferraria | `smithing` (existe) | armas, armaduras, ferramentas | lingotes, couro, madeira | forja, bigorna |
| Alquimia | `alchemy` (existe) | poções, antídotos, óleos, tinturas | ervas, cogumelos, seiva, minerais | bancada de alquimia |
| Culinária | `cooking` (existe) | refeições que recuperam fome, sede e dão bônus | carne, peixe, frutos, ervas, cogumelos | fogueira, cozinha |
| Engenharia | `engineering` (existe) | casas, pontes, oficinas (`MEL-35`) | tábuas, pedra, lingotes | bancada de obra |

**Mudança na árvore de skills:** adicionar `foraging` ("Coleta & Herbalismo", filha de `extraction`, atributos `perception` e `stamina`) ao `SKILL_RAW_ENTRIES` e ao grupo de profissões `extraction`. É a única lacuna entre o que o responsável pediu (coleta de plantas, seiva, cogumelos) e o catálogo atual. Ela entra num PR de código depois desta etapa de documentação.

### 2. A ação de coleta (em tempo real, no mundo)

1. O jogador chega a até 2,5 m do ponto e aperta a tecla de interação (ou toca no ponto, no celular).
2. O cliente envia só a **intenção**: `gather:start` com o id do ponto. O servidor confere: o ponto existe pelo gerador, está disponível, o jogador está perto, tem a ferramenta certa equipada, tem stamina e não está caído nem em voo livre.
3. Começa uma **ação com duração** (barra no HUD). Tomar dano, correr ou se afastar cancela (sem gastar o ponto).
4. Ao terminar, o servidor marca o ponto como coletado (Redis, com hora de volta), calcula quantidade e qualidade ([raridade-e-qualidade.md](raridade-e-qualidade.md)), põe o material no inventário e aplica XP pela regra de progressão que já existe (`applySkillTrainingAction`).
5. Eventos de volta: `gather:progress`, `gather:done` (material, quantidade, qualidade), `gather:cancelled`, `resource:state` (para todos na região, quando um ponto some ou volta).

Isso segue o mesmo modelo do combate: cliente manda intenção, servidor decide ([combate em tempo real](combate-em-tempo-real.md)). Coleta e combate dividem o estado "ocupado": quem está coletando pode ser atacado e a coleta cancela.

### 3. Lifeskill por lifeskill

**Lenhador.** Árvores têm "pontos de corte" pela altura e pelo DAP: uma árvore pequena cai em poucos golpes; uma emergente leva muitos e dá muito mais. A árvore derrubada vira tronco caído por um tempo e depois some; a árvore volta como muda e cresce em ciclos (a muda é só visual, o ponto volta disponível no tempo da tabela de raridade). Madeiras por espécie: carvalho (dura, ferramentas e armas), pinheiro (leve, construção, resina), bétula (casca para papel e fogo), ipê (muito dura, rara no bosque), salgueiro (flexível, arcos e cestos).

**Mineração.** Rochas soltas dão pedra; veios em paredões e rochedos dão minério; cavernas (futuro) dão os mais raros. Cada bioma tem minérios típicos: pedreira (cobre, estanho, ferro, prata), vulcânico (obsidiana, enxofre, minério de fogo), deserto (sal, gemas em leito seco), rios (argila, areia, ouro de aluvião em bateia).

**Coleta e herbalismo.** Ervas, flores e frutos por bioma (tabelas de [biomas-e-ecologia.md](biomas-e-ecologia.md)); cogumelos perto de troncos podres; musgo e líquen; fibras de capim e junco para cordas; **seiva e resina**: sangria de árvore viva (pinheiro dá resina, bordo dá seiva doce, seringueira de fantasia dá látex), que não mata a árvore e volta mais rápido que o corte. Algumas plantas só podem ser colhidas em condição certa: flor da lua à noite, cogumelo luminoso depois da chuva.

**Pesca.** Trechos de água viram pontos de pesca pelo tipo (riacho, rio, lago, mar raso, brejo). Lançar, esperar a fisgada e acertar o tempo de puxar (janela curta, validada no servidor com tolerância de latência, como a esquiva do combate). O peixe sorteado depende da água, da hora e da isca.

**Caça e esfola.** Animais de caça têm IA simples (pastam, fogem). Abater usa as regras de combate; esfolar o corpo é uma coleta com faca. Abate limpo (poucos golpes, à distância) dá couro de qualidade melhor.

**Cultivo.** Depende de construção e terreno do jogador (`MEL-35`). Sementes vêm da coleta; a qualidade da semente puxa a da colheita.

### 4. Progressão

- **Posto de 0 a 100** por lifeskill, com o XP de `xpRequiredForSkillRank` e a cascata para a skill pai (`extraction`, `crafting`) que já existem.
- **Sem trava dura:** qualquer posto pode tentar qualquer ponto. Abaixo do posto recomendado, a ação demora mais e a qualidade cai; acima, fica mais rápida e farta.
- **Trava por ferramenta:** ultra raro e lendário pedem ferramenta de nível mínimo (por exemplo, picareta de aço para mithril). Ferramentas saem da ferraria, o que liga extração e transformação.
- **Atributos:** a prática também treina os atributos primário e secundário da skill (já é assim no catálogo: mineração treina `physique` e `stamina`, pesca treina `perception` e `dexterity`).

| Nível da fonte | Posto recomendado | Ferramenta mínima |
| :--- | ---: | :--- |
| Comum | 0 | qualquer (até a mão, para ervas e galhos) |
| Incomum | 10 | básica (pedra ou bronze) |
| Raro | 25 | ferro |
| Ultra raro | 45 | aço |
| Lendário | 70 | obra-prima (qualidade 80+) |
| Único | 50 | aço, em grupo |

## Fórmulas

| Variável | Significado | Unidade | Faixa |
| :--- | :--- | :--- | :--- |
| `S` | posto da lifeskill | posto | 0 a 100 |
| `R` | posto recomendado do nível (tabela) | posto | 0 a 70 |
| `t0` | tempo base da ação (erva 2 s, minério 5 s, árvore adulta 8 s, emergente 20 s) | s | 2 a 20 |
| `r_t` | posição do nível (comum 0 a lendário 4) | — | 0 a 4 |
| `c0` | custo base de stamina (erva 2, minério 10, árvore 12) | pontos | 2 a 12 |

- **Tempo da ação:** `t = t0 × clamp(0,5; 2; 1 − 0,01 × (S − R))`
- **Stamina:** `custo = c0 × (1 + 0,25 × r_t)`
- **XP por coleta:** `xp = 10 × (1 + r_t) × clamp(0,2; 1,5; 1 + (R − S) / 50)`
- **Quantidade e qualidade:** em [raridade-e-qualidade.md](raridade-e-qualidade.md).

**Exemplos nos extremos:**

- **Iniciante** (`S = 0`) num minério raro (`R = 25`, `t0 = 5 s`): `t = 5 × clamp(1,25) = 6,25 s`; custo `10 × 1,5 = 15`; XP `10 × 3 × 1,5 = 45`.
- **Mestre** (`S = 100`) no mesmo raro: `t = 5 × clamp(0,25 → 0,5) = 2,5 s`; XP `10 × 3 × clamp(−0,5 → 0,2) = 6`. Mestre não sobe colhendo coisa fácil; precisa de fonte mais rara.
- **Emergente lendária** (`t0 = 20 s`, `R = 70`) com `S = 70`: `t = 20 s`, custo `12 × 2 = 24`, XP `10 × 5 × 1 = 50`.

## Casos de Borda

- **Inventário cheio:** o servidor recusa o começo da coleta (não gasta o ponto).
- **Dois jogadores começam juntos:** quem começou primeiro trava o ponto por até `t + 2 s`; o outro recebe "ocupado".
- **Ataque durante a coleta:** cancela, sem gastar o ponto nem a stamina já gasta (só a da ação seguinte).
- **Ferramenta quebra no meio:** a ação termina com metade da quantidade (durabilidade é do GDD de itens, a escrever).
- **Ponto na borda de duas regiões do servidor:** o dono da região do ponto decide (mesmo lease por região do combate).
- **Robôs de coleta:** limite de 2 ações de coleta por segundo por socket e detecção de padrões repetidos no painel admin.

## Dependências

- **Consome:** árvore de skills e progressão (`character-skill-catalog.ts`, `character-progression.ts`), pontos de coleta do [gerador](gerador-procedural-do-mundo.md), raridade e qualidade ([raridade-e-qualidade.md](raridade-e-qualidade.md)), estado "ocupado" e regiões do [combate em tempo real](combate-em-tempo-real.md), presença em `/ws/world-sync`.
- **É consumido por:** [itens e inventário](itens-e-inventario.md), [criação e receitas](criacao-e-receitas.md), construção (`MEL-35`), comércio, fome e sede do personagem (`hungerCurrent`, `thirstCurrent` já existem no banco).

## Ajustes

Constantes em `@covenant/shared` (proposta: `GATHER_RULES`, `TOOL_TIERS`, `HARVEST_TABLES`).

| Ajuste | Valor | Faixa segura |
| :--- | ---: | :--- |
| Alcance da interação | 2,5 m | 2 a 3,5 m |
| Fator de tempo mínimo / máximo | 0,5 / 2 | 0,4 a 0,7 / 1,5 a 3 |
| Peso do posto no tempo | 0,01 por posto | 0,005 a 0,02 |
| XP base por coleta | 10 | 5 a 20 |
| Limite de ações por segundo | 2 | 1 a 4 |
| Janela de puxar na pesca | 600 ms | 400 a 900 ms |

## Requisitos de Arte/Áudio/UI

- Animações: cortar, minerar, agachar e colher, lançar a linha e puxar, esfolar (coordenar com a frente de animação do herói).
- HUD: barra de ação, dica do ponto (nome, nível de raridade em texto e cor, ferramenta pedida), notificação do material com qualidade (ver `arte-ui-hud-game`).
- Mundo: a árvore cortada cai e vira tronco; o veio perde o brilho; a erva colhida some e volta.
- Áudio: golpes de machado e picareta, água, folhagem; trilha de coleta do `GameAudioDirectorStore` (já existe uma trilha de fazenda e coleta no catálogo de músicas).

## Critérios de Aceite

- **Dado** um jogador a 2 m de um ponto disponível com a ferramenta certa, **quando** envia `gather:start` e espera o tempo, **então** recebe o material e o ponto fica indisponível para todos na região (gateway e E2E).
- **Dado** um jogador a 5 m, **quando** envia `gather:start`, **então** o servidor recusa (unitário).
- **Dado** uma coleta em andamento, **quando** o jogador toma dano, **então** a coleta cancela e o ponto continua disponível (unitário).
- **Dado** os exemplos de fórmula acima, **quando** calculados, **então** os resultados batem (unitário no shared).
- **Dado** a skill `foraging`, **quando** o catálogo é carregado, **então** ela aparece no grupo `extraction` e treina `perception` e `stamina` (unitário).

## Questões em Aberto

- **Decidido em 2026-12-19 (responsável aprovou as recomendações):** primeira versão com lenhador, mineração, coleta e herbalismo, pesca e caça; cultivo junto com o `MEL-35`; transformação em [criacao-e-receitas.md](criacao-e-receitas.md).
- **Decidido em 2026-12-19 (responsável aprovou as recomendações):** só a pesca tem tempo de puxar; o resto é segurar a ação, para ficar leve no celular.
- **Decidido em 2026-12-19 (responsável aprovou as recomendações):** seiva e resina ficam na coleta (`foraging`), porque não derrubam a árvore.
