# Colisão e Física do Mundo

> Status: Em implementação (dobra da grama feita em 2026-12-20; colisor do tronco e da pedra pela malha do modelo em 2026-12-23; o resto depende do `MEL-45` e `MEL-43`) · Atualizado: 2026-12-23 · Camada: Mundo e Gameplay · Prioridade: P1 · Backlog: `MEL-58`

## Resumo

Define o que bloqueia, o que empurra e o que só se dobra no mundo: herói, outros jogadores, criaturas, árvores, rochas, construções, terreno, água e vegetação macia. O cliente continua usando o Havok (que já move o herói) para a sensação de andar e pular. O servidor, que manda no jogo em tempo real, confere a mesma coisa com geometria simples (círculos e altura do terreno) a partir dos mesmos dados determinísticos do `@covenant/shared`, sem rodar um motor de física. A vegetação baixa não tem corpo físico: ela se dobra no shader quando alguém passa, somada ao [vento](vento.md).

## Visão Geral

Pedido do responsável em 2026-12-20: o vento e a colisão é que vão mover os objetos do mundo, não animações prontas. Hoje:

| O que existe | Onde | Situação |
| :--- | :--- | :--- |
| Herói com cápsula do Havok (`PhysicsCharacterController`, 1,75 m × 0,3 m, degrau de 0,35 m) | `chibi-character.controller.ts` | funciona |
| Terreno com `PhysicsShapeHeightField` por pedaço, só nos pedaços perto (raio ≤ 1) | `world-chunk-assembly.ts` | funciona |
| Árvores e rochas como cilindros estáticos agrupados por pedaço, no lugar e na grossura do tronco medidos na malha do modelo (desde 2026-12-23) | `world-scenery-colliders.ts`, `world-scenery-footprint.*.ts` | funciona |
| Outros jogadores | `remote-avatars.view.ts` | sem corpo, atravessáveis |
| Grama, flores, arbustos | shaders | sem colisão; a grama está parada desde 2026-12-20, com o gancho `windBend` para o vento |
| Servidor | `resolveAuthoritativeMove` em `world-movement-rules.ts` | só confere velocidade e limites do mapa; **não sabe que árvores e rochas existem** |

## Fantasia do Jogador

"Abro caminho pelo capim alto e vejo a trilha que deixei; desvio de troncos enormes; me escondo atrás de uma rocha e a flecha bate nela."

## Regras Detalhadas

### 1. Camadas de colisão

Cada corpo do Havok recebe uma camada (máscara de colisão do Havok: `membership` e `collideWith`).

| Camada | O que é | Corpo no cliente | Existe no servidor |
| :--- | :--- | :--- | :--- |
| `TERRENO` | chão do mapa | `PhysicsShapeHeightField` estático por pedaço | sim, pela altura (`sampleTerrainHeight`) |
| `SOLIDO` | troncos, rochas grandes, construções, muros da praça, estruturas de jogador (`MEL-35`) | estáticos, agrupados por pedaço | sim, como círculos (e retângulos para construções) |
| `HEROI` | o personagem do próprio jogador | `PhysicsCharacterController` | sim, como ponto com raio 0,3 m |
| `CRIATURA` | criaturas do combate | cápsula cinemática que segue a posição do servidor | sim, como círculo (o servidor simula) |
| `OUTRO_JOGADOR` | avatares remotos | sem corpo | sim, só para combate (alvo) |
| `PROJETIL` | flechas e magias | só visual, raio de teste | sim, segmento contra círculos |
| `GATILHO` | água, pontos de coleta, borda da praça | sensores (não bloqueiam) | sim, por área |
| `VEGETACAO_MACIA` | grama, flores, ervas, mudas abaixo de 2 m, arbustos | **sem corpo**: dobra no shader e, nos arbustos, deixa o passo mais lento | não |

### 2. Quem bloqueia quem

| | Terreno | Sólido | Herói | Criatura | Outro jogador | Vegetação macia |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Herói** | bloqueia | bloqueia | — | empurra de leve | atravessa | dobra |
| **Criatura** | bloqueia | bloqueia | empurra de leve | se afastam entre si | empurra de leve | dobra |
| **Projétil** | para | para | acerta | acerta | acerta (só com PvP) | atravessa |
| **Câmera** | encurta | encurta | ignora | ignora | ignora | some (já existe) |

- **Jogadores não se bloqueiam** (proposta): evita que alguém feche a porta da praça ou empurre outro para fora de um penhasco. O personagem remoto só dobra a grama.
- **Criatura e herói "empurram de leve":** no cliente, se a cápsula do herói entra na criatura, ele é empurrado para fora devagar, sem travar. Não é parede dura, porque a posição da criatura chega com até ~150 ms de atraso e uma parede dura faria o herói "bater no ar". No servidor, a criatura nunca entra no círculo do jogador (separação mínima de 0,8 m).

### 3. Vegetação que se dobra

- **Grama, flores e ervas:** o shader recebe as posições de até **8 atores** perto da câmera (o herói, os outros jogadores e as criaturas mais próximos), cada um com um raio. A lâmina dentro do raio se dobra para longe do centro, mais na ponta, menos na raiz. É o mesmo shader que o vento usa; as duas dobras somam, e a da passagem vence quando apontam para lados opostos.
- **Trilha que fica (só `ultra`, fase 3):** uma textura pequena em volta da câmera (64 × 64 m, 0,5 m por pixel) guarda onde alguém passou. A grama pisada levanta de novo em ~3 s. Nos outros perfis a dobra só existe enquanto o ator está em cima.
- **Arbustos e samambaias:** dobram como a grama, com raio maior, e deixam o passo 20% mais lento enquanto o herói está dentro (só no cliente; o servidor já aceita a velocidade menor).
- **Mudas e árvores com menos de 2 m** (`Altura mínima para colidir` de [escala-real-da-natureza.md](escala-real-da-natureza.md)): dobram, não bloqueiam.

### 4. Árvores, rochas e construções

- **Tronco:** cilindro com raio `r = max(0,12; DAP / 2)` e altura 3 m, com o DAP pela fórmula da escala. O tamanho sai **da espécie e da altura**, não da escala do modelo. O herói não colide com a copa.
- **Rocha pequena** (até 0,35 m de altura): sem corpo; o degrau do herói sobe nela.
- **Rocha média:** cilindro.
- **Rocha grande e matacão:** caixa ou casco convexo simples (no máximo 16 vértices), para o herói não deslizar num cilindro onde a pedra é plana.
- **Árvore caída (lenhador) e tronco no chão:** cápsula deitada.
- **Construções (`MEL-35`):** caixas orientadas por peça (parede, cerca, casa), vindas do banco.
- **Quando o mundo muda** (árvore cortada, rocha minerada, estrutura construída ou destruída): o servidor avisa pelo `resource:state` que já existe no design de coleta, e o cliente refaz o agrupamento de colisores daquele pedaço (poucas dezenas de formas, menos de 1 ms).

### 5. Terreno e água

- Rampa máxima andável: **45°**. Acima disso o herói escorrega. É o ângulo do controlador do Havok; o servidor não precisa conferir.
- Colisores do terreno só nos pedaços perto do herói (raio ≤ 1, como hoje). Criaturas longe dele não precisam de corpo no cliente.
- **Água:** sensor. No MVP, entrar na água só deixa o passo mais lento; nadar fica para um GDD próprio.

### 6. Autoridade do servidor (jogo em tempo real)

O cliente manda a posição; o servidor decide se ela vale. Hoje ele só confere a velocidade, então um cliente alterado atravessa troncos e paredes. O plano:

1. **Mesmos sólidos dos dois lados.** As posições de árvores e rochas saem do gerador no `@covenant/shared` (`MEL-45`, gerador v2), que roda igual no cliente e no servidor. O servidor monta, por hexágono, uma lista de círculos `SOLIDO` sob demanda (cache em memória por região com jogador).
2. **Movimento contra obstáculos.** A cada `world:move`, depois da conferência de velocidade, o servidor testa o segmento entre a última posição aceita e a pedida contra os círculos dos hexágonos que o segmento cruza (raio do círculo + 0,3 m do herói). Se cruzar, corrige para o ponto de contato, como já faz com velocidade (`corrected`).
3. **Altura.** A posição pedida não pode ficar mais de 0,5 m abaixo do chão (`sampleTerrainHeight`) nem mais alta que o pulo permite por mais de 1 s seguido, salvo no voo livre do criador (`MEL-34`, só `ADMIN`).
4. **Combate.** O acerto continua sendo geometria simples, como no [GDD do combate](combate-em-tempo-real.md). A proposta acrescenta linha de visão para ataques à distância: a flecha para no primeiro tronco, rocha ou construção que o segmento cruza.
5. **Criaturas.** O servidor move as criaturas contornando os mesmos círculos (desvio simples por direção, sem navmesh no MVP).

### 7. Escolha do motor de física

| Opção | Cliente | Servidor | Decisão |
| :--- | :--- | :--- | :--- |
| **Havok (WASM)** | já integrado, rápido, controlador de personagem pronto | dá para rodar em Node, mas uma simulação por região custa CPU e não tem resultado igual ao do cliente | **cliente: sim (fica)**; servidor: não |
| Geometria própria no shared (círculos, retângulos, altura) | — | barata, determinística, igual nos dois lados porque usa os mesmos dados | **servidor: sim** |
| Rapier (WASM, determinístico) | trocaria um motor que funciona | seria a opção se um dia o servidor precisar de física de verdade (veículos, objetos que rolam) | reserva, não agora |
| Ammo.js / Cannon | mais lentos e sem manutenção ativa | — | não |

## Fórmulas

| Variável | Significado | Unidade | Faixa |
| :--- | :--- | :--- | :--- |
| `DAP` | diâmetro do tronco a 1,3 m (fórmula da escala) | m | 0,02 a 2 |
| `rH` | raio do herói | m | 0,3 |
| `rA` | raio de dobra do ator na grama | m | 0,6 a 2,5 |
| `d` | distância planar entre a lâmina e o ator | m | — |
| `h` | altura relativa do vértice (0 raiz, 1 ponta) | razão | 0 a 1 |

- **Raio do tronco:** `r = max(0,12; DAP / 2)`.
- **Teste do servidor:** o segmento `A → B` cruza o círculo `(c, r)` se a distância de `c` ao segmento for menor que `r + rH`. Ponto corrigido: o primeiro ponto do segmento a `r + rH` de `c`, menos `0,05 m`.
- **Dobra da grama:** `força = (1 − smoothstep(0,3 × rA, rA, d))`; deslocamento da ponta `= direção_para_fora × 0,8 × h² × força` (vezes a altura da lâmina), com a ponta baixando `0,5 × h × força`.
- **Raio de dobra:** herói `0,7 m`, criatura `0,6 × tamanho`, arbusto `1,2 × rA`.

**Exemplos nos extremos:**

- Carvalho adulto de 20 m: `DAP = 0,9 m`, raio 0,45 m; o herói para com o centro a 0,75 m do centro do tronco.
- Muda de 0,8 m: abaixo de 2 m, sem corpo; só dobra.
- Cliente alterado manda a posição do outro lado de uma araucária (`r = 0,5 m`) a 4 m de distância: o segmento passa pelo tronco, o servidor corrige a posição para antes do tronco, a 0,8 m do centro dele.
- Herói parado no meio do capim: `d = 0` dá `força = 1`, a grama em volta dos pés fica deitada para fora, sem passar pelo corpo.

## Casos de Borda

- **Atraso de rede com obstáculo:** o cliente e o servidor usam os mesmos círculos; a diferença fica nos poucos centímetros entre a cápsula do Havok e o ponto com raio do servidor. O servidor tolera `0,1 m` de entrada no círculo antes de corrigir.
- **Volta do mapa:** testes de segmento usam `wrappedPlanarDelta`, como o resto do movimento.
- **Pedaço ainda sem colisor no cliente** (chegando rápido demais): o servidor continua conferindo, então ninguém atravessa um tronco por causa disso; no cliente, o pedaço com o herói dentro sempre recebe colisor primeiro (já é a prioridade do streaming).
- **Árvore cortada por outro jogador enquanto alguém está encostado:** o colisor some; nada acontece com quem estava encostado.
- **Estrutura construída em cima de alguém:** o `MEL-35` recusa a construção se um jogador ou criatura estiver dentro da área.
- **Voo livre (`MEL-34`):** ignora tudo e não conta para obstáculos no servidor, mas só para `ADMIN`.
- **Versões diferentes do gerador:** o handshake compara a versão do gerador (já previsto no [gerador](gerador-procedural-do-mundo.md)); cliente com outra versão não entra, para os sólidos nunca divergirem.
- **Perfil `lite`:** sem trilha persistente; até 4 atores na grama em vez de 8.

## Dependências

- **Consome:** [gerador procedural](gerador-procedural-do-mundo.md) (posições determinísticas no shared), [escala-real-da-natureza.md](escala-real-da-natureza.md) (altura e DAP), [vento.md](vento.md) (mesmo shader da vegetação), `world-movement-rules.ts` (correção autoritativa), `sampleTerrainHeight`.
- **É consumido por:** [combate em tempo real](combate-em-tempo-real.md) (linha de visão, criaturas contornando obstáculos), [lifeskills e coleta](lifeskills-e-coleta.md) (árvore cortada, rocha minerada), construção (`MEL-35`), câmera.

## Ajustes

Constantes tipadas em `@covenant/shared` (proposta: `WORLD_COLLISION`).

| Ajuste | Valor | Faixa segura |
| :--- | ---: | :--- |
| Altura do cilindro do tronco | 3 m | 2 a 4 m |
| Altura mínima de planta para bloquear | 2 m | 1 a 3 m |
| Altura máxima de rocha sem corpo | 0,35 m | igual ao degrau do herói |
| Tolerância do servidor dentro do círculo | 0,1 m | 0,05 a 0,25 m |
| Separação mínima criatura × jogador | 0,8 m | 0,6 a 1,2 m |
| Atores na grama (`ultra`/`balanced`/`lite`) | 8 / 8 / 4 | 4 a 16 |
| Raio de dobra do herói | 0,7 m | 0,5 a 1 m |
| Tempo para a grama pisada levantar | 3 s | 1 a 8 s |
| Passo dentro de arbusto | 80% | 60% a 100% |
| Rampa máxima andável | 45° | 35° a 50° |

## Requisitos de Arte/Áudio/UI

- **Rochas grandes:** cada modelo leva uma forma simples de colisão (caixa ou casco de até 16 vértices) exportada do Blender junto com o GLB, ou calculada uma vez pelo script de otimização.
- **Árvores:** nenhuma exigência nova; o colisor sai da espécie.
- **Som:** farfalhar curto ao atravessar arbusto e capim alto; batida seca de flecha em madeira e pedra.
- **UI:** nenhuma.

## Critérios de Aceite

- **Dado** um carvalho de 20 m, **quando** o colisor é montado, **então** o raio é 0,45 m e a altura 3 m, sem depender da escala do modelo (unitário).
- **Dado** um `world:move` cujo segmento atravessa um tronco, **quando** o servidor confere, **então** responde `corrected` antes do tronco (unitário no shared e no gateway).
- **Dado** um `world:move` normal entre árvores, **quando** o servidor confere, **então** aceita sem correção (unitário).
- **Dado** uma flecha de criatura com um tronco no caminho, **quando** o servidor resolve o tiro, **então** ela não acerta o jogador (unitário do combate, se a linha de visão for aprovada).
- **Dado** o herói parado no capim, **quando** a cena roda sem vento, **então** só a grama dentro do raio de dobra se mexe (spec do shader).
- **Visual (PC do responsável):** atravessar capim, arbusto e floresta em `1440×900` e `375×812`, sem erro de console e sem piorar o p99 do `PerfHUD` em mais de 0,5 ms.

## Plano de Implementação

### Custo

- **Cliente:** com a densidade real (150 a 350 árvores de dossel por hectare) um pedaço de ~69 × 60 m (~0,4 ha) tem 60 a 150 troncos; com 9 pedaços com colisor, até ~1 400 formas estáticas agrupadas. É pouco para o Havok. A dobra da grama custa um laço de 8 iterações por vértice, perto do preço do vento.
- **Servidor:** cada `world:move` testa só os círculos dos hexágonos cruzados (dezenas). A 10 envios por segundo por jogador, é desprezível perto do resto do gateway.

### Fases (cada uma um commit direto na `main`)

1. **Regras puras no shared.** `WORLD_COLLISION`, raio do tronco pela espécie, teste segmento × círculo com volta do mapa, ponto de contato, e testes Vitest. Sem mexer no cliente nem no servidor.
2. **Colisores do cliente pela espécie.** `world-scenery-colliders.ts` passa a usar raio pelo DAP e altura fixa, sem escala uniforme; camadas do Havok (`membership`/`collideWith`); rochas sem corpo abaixo do degrau. Junto com o `MEL-44` (escala real), porque os dois mexem no mesmo tamanho.
3. **Dobra da vegetação.** Uniform com até 8 atores no shader da grama e dos arbustos (somando ao vento do `MEL-57`), passo mais lento no arbusto, trilha persistente no `ultra`.
4. **Servidor contra obstáculos.** Depois que o gerador v2 (`MEL-45`) puser as posições no shared: cache de círculos por hexágono, correção no `resolveAuthoritativeMove`, conferência de altura, testes Jest do gateway.
5. **Combate e mundo que muda.** Linha de visão da flecha, criaturas contornando troncos, colisor refeito quando o `resource:state` muda (`MEL-47`) e caixas das construções (`MEL-35`).

### Estado em 2026-12-23

- **Feito (fase 2, cliente):** o colisor do tronco não usa mais o cilindro fixo de 0,28 m na origem. Os modelos do Tripo são centrados pela caixa da copa, então o tronco pode ficar até 0,8 m fora da origem (jacarandá, árvore seca) e ser bem mais grosso (carvalho-ancião, ~1 m de raio a 1,2 m do chão): dava para atravessar o tronco desenhado. Agora cada modelo é cortado na altura do corpo do herói (0,9, 1,2 e 1,5 m; pedra a 20% e 40% da altura), e o centro e o raio medidos viram um cilindro girado e escalado igual à instância, até 3 m de altura, começando 0,5 m abaixo do pé. Pedra até 0,35 m não tem corpo. A medida é feita uma vez por template quando o kit da natureza chega; sem o kit valem os tamanhos dos primitivos. O raio sai da malha que aparece, não da fórmula do DAP: quando a escala real (`MEL-44`) trocar os modelos, o colisor acompanha sozinho.
- **Pendente:** a mesma pegada no `@covenant/shared` para o servidor (fase 4), pedra grande como caixa ou casco (hoje cilindro pela mediana do corte) e árvore caída como cápsula.

### Estado em 2026-12-20

Decisões do responsável (2026-12-20): jogadores não se bloqueiam, flechas e magias param em troncos, rochas e construções, e criatura e herói se empurram de leve com separação mínima de 0,8 m no servidor.

- **Feito (fase 3, parte):** a grama se dobra para longe do herói e dos outros jogadores próximos (até 8 atores, raio 0,7 m), no mesmo shader do vento ([`world-wind.model.ts`](../../apps/web/src/app/features/world-sandbox/services/world-wind.model.ts), alimentado por `world-frame-step.ts`). Jogadores já não se bloqueiam (avatares remotos não têm corpo).
- **Pendente e por quê:** colisor do tronco pelo DAP (fase 2) entra junto com a escala real (`MEL-44`), porque hoje a escala do modelo fica perto de 1 e o cilindro atual não está errado; conferência de obstáculos no servidor (fase 4) espera as posições do cenário irem para o shared (`MEL-45`); linha de visão das flechas e empurrão das criaturas esperam o servidor do combate (`MEL-43` fase 2); arbusto deixando o passo lento e trilha persistente no `ultra` ficam para depois.

## Incoerências encontradas (2026-12-20)

| # | Onde | O problema | Como fica |
| :---: | :--- | :--- | :--- |
| 1 | `world-scenery-colliders.ts` × [escala §7](escala-real-da-natureza.md) | O código escalava o cilindro inteiro pela escala do modelo (`0,28 × 2,2 m` vezes `s`), na origem do modelo. | Resolvido em 2026-12-23: raio e centro medidos na malha, altura fixa de 3 m (ver Estado). |
| 2 | [doc 29 §2](../29-plano-desempenho-do-mundo-3d.md) e [doc 11](../11-performance-hardware-gates-e-mobile.md) | Ainda citam colisor de malha (`MESH`) por pedaço. O código usa `PhysicsShapeHeightField` desde o `MEL-26` (o doc 03 já está certo). | Texto histórico de diagnóstico; o estado atual está no doc 03 §4. |
| 3 | [doc 30 §8.3](../30-guia-de-estilo-do-mundo.md) | Ainda fala em "fase de vento diferente por instância", que era o balanço próprio retirado da grama em 2026-12-20 (o §8.4 já foi corrigido). | Com o vento global, a variação por instância vira só rigidez por espécie; corrigir o §8.3 na fase 2 do [vento](vento.md). |
| 4 | [combate-em-tempo-real.md](combate-em-tempo-real.md) | O acerto à distância não considera obstáculos: a Arqueira acerta através de troncos. | Proposta de linha de visão (§6.4), depende do OK do responsável. |
| 5 | Servidor (`world-movement-rules.ts`) | Só confere velocidade; com posições alteradas dá para atravessar troncos e, no futuro, paredes de construções. | Fase 4 deste plano. |

## Questões em Aberto

- Trilha que fica na grama: só no `ultra`, ou também no `balanced`? Sugestão: só no `ultra` no começo, depois medir.
