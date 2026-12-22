# Gerador Procedural do Mundo

> Status: Aprovado (código pendente, `MEL-45`) · Atualizado: 2026-12-20 · Camada: Mundo · Prioridade: Alta

## Resumo

Desenho do script que gera o mundo inteiro sozinho a partir de uma semente: relevo, clima, água, biomas, vegetação por camada, restos naturais, pontos de coleta com raridade e locais de fauna. Não há escultura nem pintura manual do mapa. O resultado é realista (segue as regras ecológicas de [biomas-e-ecologia.md](biomas-e-ecologia.md)), aleatório (cada semente dá um mundo diferente) e igual para todos os jogadores. Ele evolui o gerador que já existe em `@covenant/shared` em vez de substituí-lo.

> **Decisão 2026-12-22:** o mundo continua fictício. Continentes, mares, relevo e biomas seguem deste gerador; a Terra real só escolhe hora, estação, céu e clima de cada ponto ([estacoes-e-duracao-real.md](estacoes-e-duracao-real.md), [ceu-e-clima-real.md](ceu-e-clima-real.md)).

## Visão Geral

Para o jogador, o mundo simplesmente existe: rios descem das serras para o mar, a mata fica mais densa perto da água, o cerrado aparece onde é quente e seco, cogumelos nascem perto de troncos podres. Ele nunca vê um padrão repetido nem uma borda reta. Para o time, mudar o mundo é mudar dados (tabelas de bioma e espécie) ou a semente, nunca mexer em posições à mão.

## Fantasia do Jogador

"Esse mundo parece natural. Se eu seguir o rio, vou achar o mar; se eu entrar na mata velha, vou achar madeira boa e cogumelos raros."

## Regras Detalhadas

### 1. O que já existe e continua valendo

| Peça | Onde | O que faz |
| :--- | :--- | :--- |
| Mapa periódico (dá a volta nas bordas) | `world-map-layout.ts` | `Terras de Porto Alvor`: 2.304 × 2.672 hexágonos de 2,5 m de raio (~10 × 10 km), pedaços de 16 hexágonos (~69 × 60 m) |
| Ruído periódico e isolinhas | `world-periodic-noise.ts` | base de todos os campos |
| Altura natural e praça | `world-terrain-field.ts` | `sampleNaturalHeight`, `isInsidePlaza`, `worldSpawnPosition` |
| Clima e biomas | `world-biome-field.ts` | `BIOME_CLIMATE` com umidade, aspereza e calor; dono do ponto; trilhas |
| Relevo por bioma | `world-relief-field.ts` | colinas, montanhas, terraços, dunas, cânions, ravinas, vulcões, baixadas |
| Ecologia e posições no cliente | `world-biome-catalog.model.ts`, `world-biome-ecology.model.ts`, `world-scenery.model.ts`, `world-ground-cover.model.ts` | o que nasce onde, por hexágono, com sorteio determinístico |
| Streaming | `world-chunk-streamer.ts` | carrega pedaços num raio de 2 pedaços em volta do jogador |

Regras do catálogo que continuam: tudo é **determinístico** (só depende da semente e da posição), **periódico** (sem emenda na volta do mapa), praça plana e calma, relevo forte depende do bioma.

### 2. Pipeline (ordem das etapas)

```text
semente do mapa
  │
  ├─ 1. Campos macro (por ponto, em qualquer lugar):
  │      altura · temperatura · umidade · aspereza · perigo
  │
  ├─ 2. Hidrologia (uma vez por mapa, grade grossa):
  │      escoamento → rios, lagos, nascentes, umidade do solo
  │
  ├─ 3. Biomas: clima + água + altitude → pesos por bioma, dono do ponto, transições
  │
  ├─ 4. Manchas internas: idade da mata, cobertura do dossel,
  │      clareiras, idade da lava, manchas de flor e de capim
  │
  ├─ 5. Chão: textura e umidade do solo (já existe, ganha umidade e serrapilheira)
  │
  ├─ 6. Vegetação por camada, de cima para baixo:
  │      emergentes → dossel → sub-bosque → arbustos → herbáceas → chão
  │      (cada camada lê a sombra das de cima)
  │
  ├─ 7. Restos e detalhes dependentes: troncos caídos, tocos,
  │      cogumelos, musgo, galhos, pedras soltas
  │
  ├─ 8. Pontos de coleta: plantas, árvores, minérios, pesca, com raridade
  │      (raridade sorteada só no servidor)
  │
  └─ 9. Fauna: áreas de caça e acampamentos de criaturas por bioma e perigo
```

As etapas 1, 3, 4, 5, 6 e 7 são funções puras de `(semente, posição)` e rodam igual no cliente e no servidor. A etapa 2 precisa enxergar o mapa inteiro, então roda uma vez por mapa (ver §4). As etapas 8 e 9 têm parte pura (onde ficam) e parte do servidor (raridade, estado de coletado, criaturas vivas).

### 3. Campos macro (etapa 1)

| Campo | Como gerar | Uso |
| :--- | :--- | :--- |
| Altura | o que já existe (`sampleNaturalHeight` + relevo por bioma) | relevo, água, temperatura |
| Temperatura | ruído periódico de ~3 a 5 km + queda com a altitude (6,5 °C por 1.000 m no mundo real, ampliada para o relevo do jogo) | biomas, neve, cor das plantas |
| Umidade | ruído periódico de ~2 a 4 km + bônus perto de rios e lagos (da etapa 2) − sombra de chuva atrás de serras | biomas, densidade, musgo, fungos |
| Aspereza | o que já existe em `BIOME_CLIMATE` | pedreira, vulcânico, relevo |
| Perigo | distância até a praça mais próxima, em anéis (0 na praça, sobe para fora), com ruído leve | força das criaturas e chance de raridade |

O código atual já escolhe o bioma por umidade, aspereza e calor (`BIOME_CLIMATE`). A proposta só torna esses campos explícitos e reaproveitáveis (a umidade passa a sentir a água, a temperatura passa a sentir a altitude). É o método de Red Blob Games: ruídos independentes de altura e umidade e consulta numa tabela de biomas ([Red Blob Games](https://www.redblobgames.com/maps/terrain-from-noise/)), na linha do diagrama de Whittaker (temperatura × chuva → bioma) ([Wikipedia, Bioma](https://en.wikipedia.org/wiki/Biome)).

### 4. Hidrologia (etapa 2)

Ruído puro não garante rios que descem até o mar nem número certo de lagos, porque cada ponto não sabe dos outros ([Red Blob Games](https://www.redblobgames.com/maps/terrain-from-noise/)). Por isso a água é calculada uma vez por mapa:

1. **Grade grossa** de 32 m sobre o mapa inteiro (~312 × 312 = ~97 mil células), periódica.
2. **Preencher depressões** (algoritmo _priority-flood_): toda célula ganha um caminho para o mar; depressões grandes viram **lagos**.
3. **Direção de escoamento** (para a vizinha mais baixa) e **acúmulo** (quantas células drenam por ela).
4. **Rios** onde o acúmulo passa de um limite; a largura cresce com a raiz do acúmulo (de 2 m no riacho a 30 m no rio grande). **Nascentes** no começo de cada rio.
5. **Escavar** o leito na altura fina (vale em V no alto, em U na planície) e marcar umidade do solo alta perto da água.
6. **Saída (decidido em 2026-12-19):** um arquivo pequeno gerado pelo script e versionado (`world-hydrology.<mapa>.bin`, poucas centenas de KB). Cliente e servidor leem o mesmo arquivo.

Isso abre rio, lago, cachoeira (degrau no leito), delta e mata ciliar, que hoje estão como "Futuro" no catálogo.

### 5. Biomas e transições (etapa 3)

> As regras de onde cada bioma pode existir, a ordem relevo → clima → bioma e os testes de coerência estão em [coerencia-bioma-relevo-clima.md](coerencia-bioma-relevo-clima.md).

- Pesos por bioma a partir do clima (como hoje) com três regras novas: perto de rio entra a **mata ciliar** como faixa; temperatura baixa e altitude alta puxam araucária, tundra e neve (fase 2); costa puxa praia, restinga e mangue (fase 2).
- **Dono do ponto** continua para a textura do chão (catálogo §1.1). Para as plantas, a transição é mais larga (60 m, [biomas-e-ecologia.md](biomas-e-ecologia.md) §7): cada espécie usa o peso do seu bioma, não só o do dono.

### 6. Manchas internas (etapa 4)

| Mancha | Como gerar | Efeito |
| :--- | :--- | :--- |
| Idade da mata | ruído de ~400 a 800 m | mata velha: árvores mais altas, mais emergentes, mais troncos caídos e fungos, mais chance de raridade |
| Cobertura do dossel | ruído de ~80 a 150 m dentro da faixa do bioma | decide mata fechada, aberta, savana ou campo |
| Clareiras | pontos esparsos (Poisson com raio de ~150 m) com raio de 7 a 20 m | buraco no dossel, cheio de mudas e flores, com um tronco caído no meio |
| Idade da lava | ruído largo por fluxo | vulcânico: de rocha nua a mata pioneira |
| Manchas de flor e capim | ruído de 15 a 25 m | espécies em grupos, alturas por mancha |

### 7. Vegetação por camada (etapa 6)

**Distribuição:** cada camada usa amostragem de disco de Poisson (pontos que nunca ficam mais perto que um raio mínimo, sem parecer grade) ([Bridson 2007](https://www.cs.ubc.ca/~rbridson/docs/bridson-siggraph07-poissondisk.pdf)), que é a recomendação para espalhar árvores ([Red Blob Games](https://www.redblobgames.com/maps/terrain-from-noise/)). Para ficar determinístico, periódico e local a cada pedaço:

- **Ladrilhos de Poisson pré-calculados:** um conjunto pequeno de ladrilhos de 64 × 64 m que se encaixam nas bordas, gerados uma vez e versionados. Cada célula do mundo escolhe um ladrilho e um giro pela semente. Um pedaço só precisa dos ladrilhos que o cobrem.
- **Raio por camada:** emergentes 25 m; dossel 6 a 10 m (vem da densidade da espécie); sub-bosque 3 a 5 m; arbustos 1,5 a 3 m; herbáceas e chão continuam no sistema de tapete por código (doc 30 §8.4), que já é por grade com sorteio.
- **Aceitar ou não cada ponto:** `chance = densidade_local / densidade_máxima_do_ladrilho` (fórmula em [biomas-e-ecologia.md](biomas-e-ecologia.md)), com a adequação do local (§8).
- **De cima para baixo:** cada camada grava uma **sombra** simples (copa projetada num mapa de 2 m por pedaço). A camada de baixo lê a luz que sobrou: samambaia e musgo preferem sombra, flores e grama preferem luz.
- **Exclusão:** um ponto de camada baixa não nasce dentro do tronco de uma árvore (raio do DAP + 0,3 m) nem numa trilha.

### 8. Regras de adequação e dependências

Cada espécie tem uma função de adequação de 0 a 1, feita de fatores multiplicados. Exemplos:

| Espécie ou objeto | Fatores |
| :--- | :--- |
| Samambaia | umidade alta, luz baixa, inclinação até 35°, solo de terra |
| Musgo de chão | umidade alta, luz baixa; também sobre troncos caídos e no topo de rochas |
| Cogumelo de chão | umidade alta, a até 2 m de tronco caído, toco, raiz ou base de árvore; mais na mata velha |
| Orelha-de-pau | só em tronco caído ou árvore morta |
| Salgueiro, taboa | até 15 m da água; taboa só na faixa de 0 a 1,5 m de profundidade |
| Flor de campo | luz alta, umidade média |
| Arbusto de borda | perto da borda da mata (até 20 m da mudança de cobertura) |
| Planta de fresta | só em chão de pedra, perto de rocha |
| Muda de árvore | luz média ou alta (clareira, borda); também sobre tronco podre (tronco-berçário) |
| Cacto | calor alto, umidade baixa, chão de areia ou terra rachada |

Os troncos caídos, tocos e árvores mortas (etapa 7) saem da própria população de árvores: uma fração das árvores de dossel sorteadas nasce morta em pé ou caída, com direção de queda sorteada e comprimento igual à altura da árvore. Assim o tronco caído sempre combina com a espécie em volta.

### 9. Pontos de coleta e fauna (etapas 8 e 9)

- **Onde:** função pura. Uma fração das plantas, árvores, rochas e trechos de água vira **ponto de coleta** (`ResourceNode`), com id estável derivado de `(mapa, pedaço, camada, índice)`.
- **Raridade:** sorteada **no servidor** com um sal secreto que não vai para o cliente, para ninguém calcular onde estão os lendários lendo o código. O cliente só sabe a raridade quando o servidor manda o estado dos pontos perto do jogador (detalhes em [raridade-e-qualidade.md](raridade-e-qualidade.md)).
- **Estado:** coletado ou disponível, com hora de volta, guardado no Redis por região (sem gravar no Postgres a cada coleta, por causa do consumo do Neon do `MEL-42`).
- **Fauna:** áreas de caça e acampamentos de criaturas em posições determinísticas por bioma e anel de perigo (o [combate em tempo real](combate-em-tempo-real.md) já define acampamentos fora da praça); a simulação das criaturas é do servidor.

### 10. Encaixe no streaming

| Item | Onde roda | Quando |
| :--- | :--- | :--- |
| Hidrologia | script de build (ou _worker_ ao carregar) | uma vez por mapa |
| Campos, biomas, manchas, posições de vegetação e restos | _worker_ do cliente, por pedaço | ao entrar no raio de streaming |
| Árvores altas além do raio | camada separada de **impostores** por pedaço grande (~280 m), até a neblina | por anel de distância |
| Estado dos pontos de coleta | servidor → cliente pelo `/ws/world-sync` | ao entrar na região e quando muda |
| Mesmas posições no servidor | `@covenant/shared` (mesma função) | ao validar coleta e combate |

O raio atual (2 pedaços, ~140 m) serve para o chão e as plantas baixas. Com árvores de 20 a 45 m, a floresta precisa aparecer até 300 a 400 m, então as árvores ganham um anel próprio de impostores ([escala-real-da-natureza.md](escala-real-da-natureza.md) §8).

### 11. Dados por bioma (formato)

```ts
// @covenant/shared (proposta)
interface FloraSpecies {
  id: string;                         // 'carvalho', 'samambaia-a', 'taboa'
  layer: 'emergente' | 'dossel' | 'subBosque' | 'arbusto' | 'herbacea' | 'chao' | 'fungo';
  heightM: readonly [min: number, max: number];
  colorFamily: AtlasFamily;           // 'folha', 'musgo', 'latao' ...
  colorSteps: readonly [min: 1 | 2 | 3 | 4, max: 1 | 2 | 3 | 4];
  suitability: SuitabilityRule;       // umidade, luz, solo, água, inclinação, dependência
  baseRarity: RarityTier;
  harvest?: HarvestRule;              // lifeskill, ferramenta, material, quantidade
}

interface BiomeFloraEntry {
  speciesId: string;
  density: number;                    // por ha (árvores) ou cobertura 0..1
  canopy?: readonly [min: number, max: number];
}

type BiomeFlora = Readonly<Record<WorldBiome, readonly BiomeFloraEntry[]>>;
```

As tabelas de [biomas-e-ecologia.md](biomas-e-ecologia.md) são a fonte desses dados.

## Fórmulas

| Variável | Significado | Unidade | Faixa |
| :--- | :--- | :--- | :--- |
| `h` | altitude acima do mar | m | 0 a ~400 no mapa atual |
| `T0` | temperatura do ruído | °C de jogo | 5 a 35 |
| `g` | queda de temperatura com altitude (ampliada) | °C/m | 0,02 |
| `acc` | células que drenam pela célula | células | 1 a ~97 mil |
| `L` | limite de acúmulo para virar rio | células | 120 |
| `ρ` | densidade aceita / densidade máxima do ladrilho | razão | 0 a 1 |

- **Temperatura:** `T = T0 − g × h`
- **Largura do rio:** `largura = clamp(2; 30; 0,9 × sqrt(acc − L))` m, só quando `acc > L`
- **Aceite de ponto de Poisson:** aceito se `hash(semente, id_do_ponto) < ρ × adequação`

**Exemplos nos extremos:**

- Topo de serra a 300 m com `T0 = 20`: `T = 20 − 0,02 × 300 = 14 °C` (puxa araucária e campos de altitude).
- Célula com `acc = 121`: largura `clamp(2; 30; 0,9) = 2 m` (riacho). Com `acc = 1.200`: `0,9 × 33,2 = 29,9 m` (rio grande).
- Ladrilho com 400 pontos por ha e floresta pedindo 250 árvores por ha com adequação 1: `ρ = 0,625`.

## Casos de Borda

- **Volta do mapa:** ladrilhos de Poisson e hidrologia são periódicos; um rio que sai por uma borda entra pela outra.
- **Praça:** nada de rio, árvore alta ou ponto de coleta dentro da praça e da faixa calma de spawn.
- **Rio sobre trilha:** a trilha ganha um vau (trecho raso) ou, no futuro, uma ponte.
- **Mudança de semente ou de dados:** muda o mundo inteiro. Para o mundo de produção, a semente e a versão dos dados ficam fixas e versionadas; uma mudança vira migração planejada (casas e vilas do `MEL-35` dependem das posições).
- **Cliente e servidor com versões diferentes dos dados:** o handshake do `/ws/world-sync` compara a versão do gerador e recusa cliente desatualizado (pede recarregar).
- **Desempenho do _worker_:** um pedaço precisa ficar pronto em menos de 8 ms no perfil `balanced` (meta a medir no `PerfHUD`).

## Dependências

- **Consome:** tabelas de [biomas-e-ecologia.md](biomas-e-ecologia.md), alturas de [escala-real-da-natureza.md](escala-real-da-natureza.md), catálogo de relevo.
- **É consumido por:** renderização do mundo, colisões, [raridade-e-qualidade.md](raridade-e-qualidade.md), [lifeskills-e-coleta.md](lifeskills-e-coleta.md), [combate em tempo real](combate-em-tempo-real.md) (acampamentos e terreno), construção e vilas (`MEL-35`), mapa do mundo.

## Ajustes

Constantes em `@covenant/shared` (proposta: `WORLD_GENERATOR`).

| Ajuste | Valor | Faixa segura |
| :--- | ---: | :--- |
| Célula da hidrologia | 32 m | 16 a 64 m |
| Limite de rio (`L`) | 120 células | 60 a 400 |
| Ladrilho de Poisson | 64 m | 32 a 128 m |
| Variações de ladrilho | 8 | 4 a 16 |
| Mapa de sombra | 2 m | 1 a 4 m |
| Clareiras (raio de Poisson) | 150 m | 80 a 300 m |
| Queda de temperatura (`g`) | 0,02 °C/m | 0,0065 (real) a 0,03 |
| Anel de impostores de árvore | até 400 m | 250 m a neblina |
| Versão do gerador | 1 | sobe a cada mudança de dados |

## Requisitos de Arte/Áudio/UI

- Nenhum asset novo para o gerador em si. As formas simples atuais servem até o lote de modelos.
- Ferramenta de inspeção (devkit): sobrepor no mapa os campos (umidade, temperatura, perigo, idade da mata) e a contagem por camada, para revisar o mundo sem esculpir nada. Liga com o voo livre do criador (`MEL-34`).

## Critérios de Aceite

- **Dado** a mesma semente e versão, **quando** cliente e servidor geram um pedaço, **então** as listas de plantas e pontos de coleta são idênticas (unitário no shared).
- **Dado** o mapa gerado, **quando** se segue a direção de escoamento a partir de qualquer célula de terra, **então** chega ao mar ou a um lago (unitário da hidrologia).
- **Dado** um ladrilho de Poisson, **quando** se mede a menor distância entre pontos da mesma camada, **então** nunca fica abaixo do raio da camada (unitário).
- **Dado** a borda do mapa, **quando** um pedaço é gerado dos dois lados, **então** não há emenda em plantas nem em rios (unitário periódico).
- **Dado** um pedaço no perfil `balanced`, **quando** gerado no _worker_, **então** leva menos de 8 ms (medido no `PerfHUD`, versão local).

## Questões em Aberto

- **Decidido em 2026-12-19 (responsável aprovou as recomendações):** hidrologia como arquivo versionado gerado por script (simples e igual em todo lugar).
- **Decidido em 2026-12-19 (responsável aprovou as recomendações):** o mundo continua o mapa periódico de ~10 × 10 km do código. A esfera que cresce com os jogadores fica como ideia futura, sem data; a skill `jogo-design-sistema` e o agente `designer-de-jogo` foram corrigidos.
- Altitude máxima do mapa atual é baixa para neve e campos de altitude; subir o relevo das serras é decisão de arte e de jogo.
