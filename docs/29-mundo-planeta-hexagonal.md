# 29 — Requisitos do Mundo: Planeta Hexagonal sem Borda e de Tamanho Dinâmico

> **Status:** requisito de produto definido pelo Rodrigo em 2026-12-06. Ainda não implementado. A [Clareira de Porto Alvor](../apps/web/src/app/features/world-sandbox/) em `/mundo/explorar` é o primeiro passo jogável (ilha plana) e será substituída pelo planeta descrito aqui.

---

## 1. Visão

O mundo do Covenant é um **planeta redondo**. Andando sempre em linha reta, o jogador dá a volta e volta ao ponto de partida: o mapa não tem fim nem borda.

O **tamanho do planeta acompanha a quantidade de jogadores**. O mundo nunca deve ficar lotado nem vazio: com mais jogadores ele cresce, com menos jogadores ele encolhe. Conteúdo novo (regiões, cidades, biomas) também pode aumentar o tamanho mínimo do planeta.

---

## 2. Requisitos

| ID | Requisito |
| :--- | :--- |
| `REQ-MUNDO-01` | O mundo é uma esfera sem borda. Andar em linha reta dá a volta completa no planeta. Não existem paredes, abismos ou limites de mapa. |
| `REQ-MUNDO-02` | A superfície é dividida em hexágonos (poliedro de Goldberg). Uma esfera exige exatamente **12 pentágonos**; eles viram pontos especiais do mundo (santuários, capitais ou portais). |
| `REQ-MUNDO-03` | Cada hexágono guarda bioma e altura, para existirem morros, praias e água sem perder o desenho em hexágonos. |
| `REQ-MUNDO-04` | A gravidade aponta para o centro do planeta. Personagem, câmera e física usam o "para cima" local da superfície. |
| `REQ-MUNDO-05` | O tamanho do planeta é calculado a partir da **pressão de jogadores** (seção 3) e pode **crescer e diminuir**. |
| `REQ-MUNDO-06` | Conteúdo novo pode subir o **tamanho mínimo** do planeta. O planeta nunca encolhe abaixo desse mínimo. |
| `REQ-MUNDO-07` | Mudar o tamanho não apaga nem embaralha o mundo. Tudo é ancorado pela **direção a partir do centro** (latitude e longitude), não pelo número do hexágono. Ao redimensionar, cada coisa fica no mesmo lugar relativo do planeta e as distâncias entre elas aumentam ou diminuem. |
| `REQ-MUNDO-08` | O terreno (bioma e altura) é gerado de forma determinística a partir da direção na esfera. Continentes e oceanos ficam no mesmo lugar relativo em qualquer tamanho. |
| `REQ-MUNDO-09` | O planeta só encolhe se as construções e áreas reservadas continuarem cabendo sem se sobrepor. Caso contrário, o encolhimento fica bloqueado até sobrar espaço. |
| `REQ-MUNDO-10` | O servidor é a autoridade sobre o tamanho do planeta e a posição dos jogadores. Movimento é validado por distância de arco na superfície e por uma faixa de altitude em volta do raio. |
| `REQ-MUNDO-11` | Mudanças de tamanho são gravadas no Postgres junto com um evento no Outbox (`world.planet.resized`) e avisadas aos jogadores online pelo `/ws/world-sync`. |
| `REQ-MUNDO-12` | A última posição do jogador é salva como direção na esfera, para continuar válida depois de qualquer redimensionamento. |

---

## 3. Pressão de jogadores e regra de tamanho

O planeta tem **níveis de tamanho** discretos, um por frequência do poliedro de Goldberg (`10n² + 2` peças). Com hexágonos de cerca de 10 m:

| Nível | Frequência | Peças | Raio aproximado | Volta a pé (4 m/s) |
| :--- | :---: | :---: | :---: | :---: |
| 1 | 8 | 642 | 67 m | 1,7 min |
| 2 | 12 | 1.442 | 100 m | 2,6 min |
| 3 | 16 | 2.562 | 133 m | 3,5 min |
| 4 | 24 | 5.762 | 200 m | 5,2 min |
| 5 | 32 | 10.242 | 266 m | 7 min |

Regra proposta, com valores ajustáveis guardados como constantes tipadas em `@covenant/shared`:

1. **Pressão de jogadores (`P`):** média móvel de 7 dias do pico diário de jogadores online ao mesmo tempo, lida da presença no Redis. Contas cadastradas e ativas nos últimos 30 dias entram como piso (`P` nunca fica abaixo de uma fração delas), para o mundo não encolher demais numa semana fraca.
2. **Densidade alvo:** uma área alvo por jogador simultâneo (valor inicial a calibrar em teste). O nível desejado é o menor nível cuja área por jogador fica dentro da faixa alvo.
3. **Histerese:** o planeta sobe de nível quando a densidade passa do limite superior e só desce quando fica abaixo do limite inferior por 7 dias seguidos. Isso evita que ele cresça e encolha sem parar.
4. **Limites:** nunca abaixo do mínimo exigido pelo conteúdo (`REQ-MUNDO-06`) nem pelas construções (`REQ-MUNDO-09`), nunca acima do nível máximo suportado no celular.
5. **Quando aplica:** no máximo uma mudança por dia, numa janela de baixo movimento, com aviso prévio no jogo.

---

## 4. Etapas de entrega

1. **Planeta fixo jogável:** malha de Goldberg num nível fixo, gravidade esférica, câmera própria e colisão. Começa com um protótipo do `PhysicsCharacterController` do Havok com "para cima" variável, o maior risco técnico.
2. **Servidor esférico:** validação por arco, faixa de altitude, spawn e última posição como direção.
3. **Tamanho dinâmico:** tabela de estado do planeta, cálculo da pressão de jogadores, regra com histerese, evento `world.planet.resized` e redimensionamento ao vivo para quem está online.
4. **Biomas e conteúdo:** biomas por direção, os 12 pentágonos como lugares especiais e conteúdo que sobe o tamanho mínimo.

---

## 5. Pontos em aberto

- Valor da densidade alvo por jogador e do nível inicial.
- Peso exato de cadastrados, ativos em 30 dias e online na pressão de jogadores.
- Horário da janela diária de redimensionamento.
- O que os 12 pentágonos representam no mundo.
