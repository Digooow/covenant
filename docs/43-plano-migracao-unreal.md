# 43 — Plano de Migração: Covenant em Unreal Engine 5.9

> **Pedido do responsável (2026-12-28):** parar o caminho atual, migrar e refatorar tudo numa linguagem e numa engine melhores, porque o desempenho, o gráfico e a vista de longe não passaram e o jogo não usa direito os recursos do PC.
> **Quem executa:** Gemini (agente local), etapa por etapa. Este documento basta para começar do zero.
> **Estado:** plano pronto, nada migrado. Versões, requisitos e licenças conferidos em 2026-12-28. **Nada aqui foi medido na Unreal:** todo número de FPS deste plano é meta ou estimativa até sair do PC do responsável.
> **Substitui:** a decisão "Web primeiro" do [ADR-0001](adr/0001-arquitetura-web-alto-desempenho.md) e o caminho gráfico dos docs [03](03-motores-graficos-babylon-e-havok.md), [29](29-plano-desempenho-do-mundo-3d.md), [35](35-niveis-de-detalhe-por-distancia.md), [39](39-plano-otimizacao-cpu-memoria-e-streaming-mundo.md), [41](41-mundo-desenhado-pela-placa.md) e [42](42-modo-vista.md). **Continuam valendo:** os GDDs de [`design-de-jogo/`](design-de-jogo/00-indice-de-sistemas.md) e o [guia de estilo](30-guia-de-estilo-do-mundo.md).

## 1. O destino

| Parte | Hoje | Vai para | Motivo em uma frase |
| :--- | :--- | :--- | :--- |
| Engine do jogo | Babylon.js 9 no navegador | **Unreal Engine 5.9**, Windows, DirectX 12 | Já traz pronto o que nós tentamos escrever e não conseguimos: detalhe e corte feitos pela placa (Nanite), sombra e ar para vista longa. |
| Linguagem do cliente | TypeScript | **C++20** | É a linguagem da Unreal. Blueprint não entra (§9, risco da Unreal 6). |
| Servidor do mundo (andar, combate, coleta, objetos) | NestJS + Socket.IO | **C# em .NET 10**, processo próprio | Usa vários núcleos, é linguagem que o responsável já usa e tem suporte até 14/11/2028. |
| Contas, personagem, inventário, criação, livros, admin | NestJS (TypeScript) | **Fica em TypeScript** | Trocar não dá um FPS a mais e joga fora segurança já auditada (§2). |
| Gerador do mundo | TypeScript, roda no jogo | **Fica em TypeScript, mas roda uma vez só, fora do jogo** | O jogo passa a ler o resultado gravado. Velocidade de linguagem deixa de importar. |
| Física | Havok WASM | **Chaos** (da Unreal) no cliente; geometria simples no servidor | Mesma divisão do [GDD de colisão](design-de-jogo/colisao-e-fisica.md) §7. |
| Rede | WebSocket + JSON | **UDP com GameNetworkingSockets 1.6 + FlatBuffers** | Criptografado, com envio confiável e não confiável, biblioteca em C usável dos dois lados. |
| Som | Web Audio | **MetaSounds** (da Unreal), com as 38 músicas atuais | Vem na engine. |
| Telas dentro do jogo | Angular | **Slate em C++** | É texto, então o Gemini escreve, revisa e versiona. Tela em `.uasset` não dá para ler no git. |
| Mundo carregando aos poucos | chunks no navegador | **carregador próprio de ladrilhos** (§5) | O mundo dá a volta nas bordas, e o World Partition da Unreal não faz isso. |
| Banco | PostgreSQL (Neon) + Redis | **Ficam** | Não são o problema. |
| Kafka | saindo da produção | **Não volta** | Decisão de 25/12. |
| Web | jogo 3D completo | **gerenciamento e chat**, sem 3D do mundo (§6) | Decisão do responsável em 28/12. |

### Por que Unreal e não Unity

- **Pesa a favor da Unreal:** o ponto fraco provado do projeto é escrever sistema de vegetação e de distância. Foram várias tentativas disso no Babylon e nenhuma passou. A Unreal é a que menos deixa para nós nessa parte.
- **Pesa a favor da Unity:** C#, cenas em texto e um projeto só para web e desktop. Com a web virando gerenciamento e chat, a vantagem de um projeto só acabou.
- **Unity 6.7 é o plano B**, só se a etapa 1 falhar pela regra escrita nela. Os dados exportados na etapa 1 servem para as duas.

### Sobre os 200 a 300 FPS

A placa (Arc B580) roda jogos prontos de mundo aberto em 1080p entre 35 e 108 FPS de verdade. Por isso a régua é **100 FPS calculados**, e os 200 a 300 na tela vêm da geração de quadros da Intel (XeSS), que cria até 3 quadros para cada um calculado. Isso deixa a imagem lisa, mas não melhora a resposta do comando. Num monitor de 75 Hz ninguém vê mais que 75.

### O que a engine não conserta

Uma árvore com cara de massinha no Babylon continua com cara de massinha na Unreal. A engine resolve quantidade, distância, sombra, ar e desempenho. A beleza da folha, da cor e do relevo é arte, e o plano separa as duas coisas na etapa 1 para não culpar a errada.

## 2. "Tudo numa linguagem melhor": onde isso ajuda e onde não ajuda

| Parte | Troca? | Evidência |
| :--- | :---: | :--- |
| Cliente 3D | Sim, C++ | Não pela conta do TypeScript, que gasta 0,4 a 0,9 ms por quadro ([ADR-0001](adr/0001-arquitetura-web-alto-desempenho.md)). Troca porque o caminho até a placa passa pelo navegador, e a noite de 27/12 gastou 25 ms só enviando desenhos. |
| Servidor do mundo | Sim, C# | `world-sync.gateway.ts` manda cada passo de um jogador para a sala do mapa inteiro. Mil jogadores andando dariam ~10 milhões de mensagens por segundo. Precisa ser refeito de qualquer jeito, então já nasce na linguagem certa. |
| API de contas e itens | **Não** | 5.766 linhas só de autenticação (senha, MFA, passkey, Google, LGPD), com testes e auditoria. É código que espera banco e rede, onde a linguagem quase não pesa. Reescrever custa caro e pode abrir buraco de segurança. |
| Gerador do mundo | **Não por enquanto** | Roda uma vez, fora do jogo. Estimativa do [doc 40](40-regiao-fixa-e-horizonte-3d.md): ~36 h com 4 núcleos para os 200 × 200 km. Só vira C# se regravar o mundo passar de uma noite no PC do responsável na etapa 2. |
| Site | **Não** | Angular serve bem para gerenciamento e chat. |

## 3. O que se aproveita, porta, refaz e descarta

Contagem na `main` em `3051e23`: linhas não vazias, sem testes.

### 3.1 Fica como está

| Caminho | Linhas | Observação |
| :--- | ---: | :--- |
| `apps/api/src/modules/{auth,characters,inventory,crafting,books,admin,notifications,events,health,system,devkit-agent}` | ~14.000 | Ganha rotas novas (§6.3), não é reescrito. `crafting` perde a exigência de estar no mundo pelo socket antigo (`checkReach`). |
| `apps/api/src/modules/weather` | 904 | Continua buscando o clima real. O servidor do mundo lê dele e repassa. |
| `apps/api/prisma/` | 15 modelos | **Só o Prisma cria migração**, inclusive das tabelas usadas pelo C#. |
| `packages/shared/src/schemas` e regras de personagem, itens, criação | ~5.000 | Continuam sendo o contrato entre API e site. |
| `packages/shared/src/domain/world-*.ts` (relevo, clima, bioma, rios, tectônica) | ~6.600 | É o gerador. Só roda na exportação. |
| `apps/web/src/app/core/`, `home-hub`, `title-screen`, `character-studio`, `books`, `admin-console`, `devkit-agent` | ~16.000 | Viram o site novo. |
| `docs/design-de-jogo/` | 17 GDDs | Definem o jogo. Onde citam Babylon, Havok ou `/ws/world-sync`, vale a regra, não a tecnologia. |
| `art-source/` (só no PC do responsável, fora do git) | | Originais densos do Tripo. **São a melhor fonte para a Unreal**, porque o Nanite aceita malha densa. |

### 3.2 Entra convertido

| Caminho | Como entra |
| :--- | :--- |
| `apps/web/public/assets/game/models/env/arvores` (88 arquivos) e `plantas` (160) | Usar o original de `art-source/`. Sem original, o `-ultra.glb` (até 80 mil triângulos). Um modelo só por espécie: `balanced`, `lite` e cartazes não são importados, o Nanite cuida da distância. |
| `.../models/heroi/chr_heroi_aventureiro-a.glb` | Herói com esqueleto e `idle, walk, run, sprint, jump`. |
| `.../models/kit/chr_kit_animations_base.glb` | 14 animações, incluindo `sword_attack`, `roll`, `hit`, `death`. |
| `.../textures/terrain` (13 camadas `.ktx2`) | Converter para PNG e deixar a Unreal comprimir. |
| `.../audio` (38 `.mp3`) e `soundtrack-catalog.data.json` | Converter para WAV. O catálogo é lido como dado. |
| `scripts/blender/atlas-palette.json`, `apps/web/src/styles/_tokens.scss` | Geram a paleta e o estilo do Slate por script. |

> **Armadilha:** 343 dos 346 GLB usam Draco e 264 usam KTX2/Basis. A página da Epic sobre glTF não lista essas extensões na importação. Decodifique antes, com os decodificadores que o repositório já tem (`scripts/world-region/glb-decode.mjs`, `@babylonjs/ktx2decoder`). Confira também `CREDITS.txt` antes de levar qualquer arquivo de terceiros.

### 3.3 Portado para outra linguagem

| De (TypeScript) | Para | O quê |
| :--- | :--- | :--- |
| `world-movement-rules.ts`, `world-collision-rules.ts`, `world-map-layout.ts` | C# (servidor) e C++ (só a volta do mapa) | conferência de velocidade, obstáculos, mundo que dá a volta |
| `combat-realtime-rules.ts`, `apps/api/src/modules/world-combat/` (1.821) | C# | combate em tempo real e criaturas |
| `gather-rules.ts`, `item-rarity.ts`, `apps/api/src/modules/gathering/` (902) | C# | coleta, raridade, volta do ponto |
| `world-region-objects.ts`, `world-object-state.ts`, `apps/api/src/modules/world-objects/` (411) | C# e C++ (leitura) | objetos fixos, corte e renascimento |
| `world-building-rules.ts`, `apps/api/src/modules/world-building/` (1.086) | C# | posição das construções; o material continua sendo cobrado na API |
| `world-season.ts`, `world-weather.ts`, `world-wind.ts` | C# (manda o estado) | estação, clima e vento |
| `sky-ephemeris.ts`, `sky-star-catalog.ts`, `sky-meteor-showers.ts` | C++ | sol, lua e estrelas reais |
| `soundtrack-director.ts`, `soundtrack-selection.ts` | C++ | escolha da trilha |

**Regra do porte:** antes de portar, gere no TypeScript um arquivo de respostas certas (`vetores/*.json`, pelo menos 200 entradas por regra, com os extremos dos GDDs). O teste em C# ou C++ lê o mesmo arquivo e tem de dar igual (erro até `1e-4`). Sem esse arquivo, o porte não começa.

### 3.4 Refeito do zero

Desenho do chão, árvores, grama, água, céu, nuvens, sombras, câmera, voo, HUD do mundo, streaming e tela de carregamento. São as 40.859 linhas de `apps/web/src/app/features/world-sandbox/`. **Não traduza esses arquivos.** Leia o GDD e use o que a Unreal já tem.

### 3.5 Jogado fora (só na etapa 6, nunca antes)

`world-sandbox/` (menos `atlas-map/`, o mapa 2D), `combat-arena/`, `core/engine-ports/` que só o mundo usa, `apps/api/src/modules/{combat,world,world-combat,gathering,world-objects,world-building}`, Havok, `gpu-world/`, `vista/`, `sky-lab/`, perfis `lite/balanced/ultra` do mundo.

> **Armadilha:** o gerador mora dentro do site. `scripts/world-region/world-generator.mjs` puxa `world-scenery.model.ts` e mais ~40 arquivos de `world-sandbox/services/`, alguns com Babylon junto. Apagar a pasta antes de mover o gerador para `packages/world-gen` mata a fonte do mundo. A mudança é tarefa da etapa 2.

## 4. Repositórios e regras de trabalho

Repositório novo e **privado**, `covenant-jogo`. O atual continua com API, site, gerador e documentos.

```text
C:\covenant-jogo\          caminho curto: a Unreal sofre com caminho longo no Windows
  AGENTS.md                regras deste repositório (só as desta seção)
  ESTADO.md                etapa atual, último resultado, próximo passo
  cliente\                 projeto Unreal (Covenant.uproject)
    Source\CovenantCore\   C++20 puro, sem UObject: formatos, contas, volta do mapa
    Source\CovenantWorld\  ladrilhos, objetos, vegetação, céu
    Source\CovenantGame\   herói, câmera, rede, HUD
    Source\CovenantEditor\ comandos que montam tudo a partir dos dados
  servidor\                C# .NET 10 (etapa 3)
  protocolo\               esquemas FlatBuffers, fonte única das mensagens
  ferramentas\             scripts de build, medição e conversão
  dados\                   saída da exportação (fora do git)
  medicoes\                resultados e imagens de cada medição
```

**Por que repositório novo:** o atual é público, e conteúdo da Fab não deve ir para repositório público, porque a licença padrão não deixa isso claro. Além disso, os portões de lá (Sonar, CPD, Babylon) travariam cada commit de C++.

**Regras para o Gemini neste repositório:**

1. **Tudo se refaz por comando.** Material, malha, ladrilho e mapa são montados por script (Python do editor ou comando em C++) a partir de texto e dados. Editar à mão no editor sem script não conta como feito. O `.uasset` gerado fica fora do git.
2. **Unreal travada na 5.9.x.** Só correção pequena (5.9.1, 5.9.2), e só se resolver um defeito que nos atinge.
3. **Recurso marcado Experimental fica atrás de uma chave, desligado**, com o caminho estável funcionando. Hoje isso inclui Nanite Foliage, Mesh Terrain, Dynamic Wind e o próprio Unreal MCP.
4. **Regra de jogo nunca no cliente.** O cliente mostra e pede, o servidor decide.
5. **FPS só vale medido** pelo `ferramentas\medir.ps1`, no jogo empacotado, no PC do responsável. Número do editor não vale.
6. **Visual só é aprovado pelo responsável**, com imagem do mesmo ponto lado a lado. Teste de pixel não aprova visual.
7. **Um portão por etapa.** Reprovou, pare e reporte. Não comece a próxima.
8. Commit direto na `main`, sem pull request, com o projeto compilando. Enviar ao GitHub só depois que o responsável criar o repositório privado. Ao fim de cada sessão, atualize `ESTADO.md`.
9. **Não instale programa, não aceite licença e não gaste dinheiro** sem o sim do responsável.
10. No repositório `covenant`, só arquivos novos em `scripts/exportar-mundo/` até a etapa 2. O 3D do navegador está congelado: nada de grama, árvore ou FPS lá.

## 5. Como o mundo entra na Unreal

Os objetos precisam ser fixos no servidor e iguais para todos. Então o mundo vira **dado gravado**, com três leitores: o servidor, o jogo e o mapa 2D do site.

- **Ladrilhos:** o mundo (200.017 × 199.980 m) é dividido em **200 × 200 ladrilhos de ~1 km**. A divisão é exata, então a volta do mapa não tem emenda. O jogo coloca cada ladrilho na cópia mais próxima da câmera, como `nearestImage` já faz.
- **Chão:** uma malha Nanite por ladrilho, montada por comando a partir das alturas. **Não use Landscape:** o maior tamanho recomendado pela Epic é 8.129 × 8.129 pontos, e ele não dá a volta. **Não use Mesh Terrain:** é experimental.
- **Objetos:** lista por ladrilho no formato de `world-region-objects.ts` (15 bytes por objeto, número igual ao lugar dele). No jogo, viram instâncias agrupadas por espécie. Cortar uma árvore tira a instância e põe um ator que cai.
- **Vegetação baixa:** a densidade e a cor vêm do mesmo mapa que pinta o chão de longe. Assim o capim termina e o chão continua na mesma cor, sem círculo em volta do herói.
- **Tamanho em disco (estimativa):** ponto a cada 4 m dá ~125 mil triângulos por ladrilho. A 14,4 bytes por triângulo (média publicada pela Epic), são ~1,8 MB por ladrilho de terra. Se metade do mundo for terra, ~36 GB. A etapa 2 mede antes de gravar tudo.
- **Coordenadas:** o Covenant usa metros com `y` para cima; a Unreal usa centímetros com `z` para cima. `UE.X = z × 100`, `UE.Y = x × 100`, `UE.Z = y × 100`. O giro mantém o sinal. Prove com quatro objetos conhecidos antes de importar o resto.

## 6. A web: gerenciamento e chat

Decisão do responsável (28/12): a web "pode virar um sistema de gerenciamento/chat para o jogador que não está possibilitado de usar a versão desktop" e "talvez" um jogo limitado, sem combate e sem efeito de magia, com inventário e lifeskill.

### 6.1 O que ela faz

| Fica de hoje | Falta fazer |
| :--- | :--- |
| Entrar, segurança da conta, LGPD (`core/stores`, `auth`) | **Chat**: não existe nada hoje |
| Hub, Biblioteca, Admin, Devkit | Tela de **inventário e equipamento** fora do mundo (a loja `character-inventory.store.ts` já existe) |
| Estúdio de Personagem (só ele mantém o Babylon) | Tela de **criação** (o servidor está pronto, falta a tela) |
| Mapa 2D (`world-sandbox/atlas-map/`) | Ficha, skills, avisos e página para baixar o jogo |

### 6.2 O jogo limitado vale a pena?

**Vale, desde que não tenha o mundo 3D.** Manter um passeio 3D no navegador obrigaria a cuidar para sempre das 40 mil linhas que estamos abandonando, com o mesmo problema de FPS.

| Atividade na web | Custo | Veredito |
| :--- | :--- | :--- |
| Inventário, equipamento, skills, criação | Baixo: as regras já estão na API | **Sim, etapa 6** |
| **Expedição de coleta:** escolher lifeskill e um lugar já visitado; o personagem trabalha por um tempo e volta com material | Médio: precisa do servidor do mundo, limite por dia e rendimento menor que o do desktop | **Sim, etapa 8** |
| Cultivo e loja do personagem | Médio, e depende de construção (`MEL-35`) | Depois |
| Andar pelo mundo em 3D, pescar em tempo real, combate | Alto: é um segundo jogo | **Não** |

A expedição usa os **mesmos pontos de coleta** do mundo, então não cria item do nada, e combina com o `CharacterPresenceMode` que já existe no banco (`OFFLINE_ROUTINE`, `OFFLINE_SHOP`, `OFFLINE_GUARD`).

### 6.3 O que o servidor precisa oferecer para web e desktop usarem o mesmo personagem

1. **Um dono por dado.** A API é dona de conta, inventário, skills, criação e chat. O servidor do mundo é dono de posição, vida em combate, objetos, criaturas e pontos de coleta. Ninguém escreve no dado do outro.
2. **Um corpo por personagem.** Tabela `PlaySession`, com uma sessão ativa por personagem (`DESKTOP` ou `EXPEDICAO`) e prazo que se renova. Entrar pelo desktop encerra a expedição e entrega o que já foi colhido.
3. **Gerenciar é sempre permitido**, mesmo com o desktop aberto. O `inventoryVersion` que já existe impede que os dois gravem por cima um do outro: quem chega com versão velha recarrega. Trocar equipamento em combate é recusado.
4. **Entrega sem duplicar.** O servidor do mundo entrega item pela rota interna `POST /internal/v1/grants`, com um `grantId` único gravado no Postgres. Repetir o pedido não entrega duas vezes.
5. **Aviso nos dois lados.** Mudou o inventário, a API avisa o site e o servidor do mundo pelo `OutboxEvent` que já existe.
6. **Entrada do desktop.** O jogo abre o navegador do sistema para entrar (PKCE com retorno em `127.0.0.1`), então senha, MFA, passkey e Google continuam iguais. A API devolve uma sessão opaca e, na hora de entrar no mundo, uma passagem assinada (Ed25519) de 60 s e uso único, que o servidor C# confere sozinho.
7. **Chat na API** (`apps/api/src/modules/chat`), por WebSocket puro com JSON, que a Unreal e o navegador falam sem biblioteca extra. Canais: global, região, grupo e sussurro. Já nasce com limite por conta, bloquear, denunciar e prazo de guarda das mensagens (LGPD, [doc 16](16-cookies-lgpd-e-requisitos.md)).

## 7. Etapas

Cada etapa tem entrega, trabalho, conferência e a condição de passar ou parar. **A etapa 1 decide se o resto acontece.**

### Etapa 0 — Preparar

- **Só o responsável:** itens 1 a 6 da §8.
- **Gemini:** cria a pasta e a estrutura da §4, `AGENTS.md`, `ESTADO.md` e um projeto Unreal C++ vazio (DirectX 12, SM6, Nanite e Virtual Shadow Maps ligados, Lumen desligado). Liga o Unreal MCP (`ModelContextProtocol.GenerateClientConfig Gemini`; no Antigravity, `serverUrl` `http://127.0.0.1:8000/mcp`). Escreve `ferramentas\compilar.ps1`, `empacotar.ps1` e `medir.ps1`.
- **Conferência:** uma cena de teste com 10 mil cópias de uma malha densa com Nanite, rodando empacotada.
- **Passa se:** compila e empacota pela linha de comando, sem abrir o editor; a cena roda **10 minutos sem cair** na Arc B580; `medir.ps1` grava um relatório com FPS médio, pior 1%, tempo de CPU, de placa e memória de vídeo.
- **Para se:** a placa derrubar o Nanite. Há relato recente de queda numa Arc A750 com driver atual. Tente o driver mais novo e o anterior. Se cair nos dois, vá para o plano B.

### Etapa 1 — A prova: a vista voando

**Entrega:** um executável em que o responsável voa sobre o mesmo lugar do [doc 42](42-modo-vista.md) (`x -95000, z -23000`, subindo até ~566 m, olhando para nordeste) e compara com os prints de referência dele.

**Trabalho do Gemini, nesta ordem:**

1. **Exportar** (repositório `covenant`, arquivos novos em `scripts/exportar-mundo/`), usando `sampleSurfaceHeight`, `generateChunkScenery` e `encodeRegionObjects`, com `x -95000, z -23000` no centro:
   - alturas: 4 × 4 km com ponto a cada 1 m; 24 × 24 km a cada 8 m; 140 × 140 km a cada 64 m;
   - objetos: todos em 4 × 4 km; só árvores em 20 × 20 km (~22 min com 4 núcleos, pela taxa do doc 40);
   - bioma, cor do chão e densidade de capim por ponto.
   A área passa da borda do mapa de propósito: prova a volta sem emenda.
2. **Montar o chão** em malhas Nanite por comando, com os três anéis casando nas bordas.
3. **Trazer as árvores, pedras e arbustos** (§3.2), com `Preserve Area` nas folhas, e colocar as instâncias da lista.
4. **Luz e ar:** sol, Sky Atmosphere, Sky Light e névoa por altura. O alvo é a serra ficar azul em camadas. Cores de `atlas-palette.json` e regras do [doc 30](30-guia-de-estilo-do-mundo.md).
5. **Capim** em volta da câmera, com o chão de longe na mesma cor. Vento só perto.
6. **Voo livre** e uma tela com FPS, tempo de CPU e de placa.
7. **Três rotas gravadas de 60 s**, sempre iguais: a pé na mata; voo rasante a 30 m; subida até 566 m girando 360°.
8. **Medir** as três rotas com a luz em três níveis: sem Lumen, Lumen Lite e Lumen completo. Tirar imagem de cinco câmeras fixas.

**Régua (jogo empacotado, 1920 × 1080, sem trava de quadro, sem quadro gerado, só o jogo aberto):**

| Medida | Passa | Uma rodada de ajustes | Para |
| :--- | :--- | :--- | :--- |
| FPS médio em cada rota, com XeSS ou TSR em Qualidade | **100 ou mais** | 75 a 99 | menos de 75 depois dos ajustes |
| Pior 1% dos quadros | até 16,7 ms | até 25 ms | acima disso depois dos ajustes |
| Memória de vídeo | até 10 GB | até 11,5 GB | estoura os 12 GB |
| Queda em 30 min de voo | nenhuma | | qualquer queda que se repita |
| Coisa surgindo ou sumindo no voo | nenhuma | | se só sumir cortando alcance |
| **Vista aprovada pelo responsável**, lado a lado com o navegador e com os prints dele | sim | refazer a arte (abaixo) | |

O FPS sem XeSS/TSR também é anotado, para ninguém se enganar. Passa com o nível de luz mais bonito que ainda bate a régua.

- **Ajustes permitidos na rodada extra:** nível de Lumen, qualidade das sombras, alcance do vento e do capim, nuvens. Não vale cortar árvore nem distância.
- **FPS passou e o visual não:** o problema é a arte, não a engine. Troque 5 árvores e o capim por vegetação de qualidade (Fab gratuita, com o aceite do responsável) no mesmo lugar e mostre de novo. Isso separa "engine ruim" de "modelo ruim" e diz se vale refazer os modelos.
- **FPS ficou entre 75 e 99 depois dos ajustes:** pare e mostre. O responsável decide entre aceitar esse número e testar a Unity.
- **FPS ficou abaixo de 75:** pare. Com o sim do responsável, repita os passos 2 a 8 em **Unity 6.7 com URP**, com os mesmos dados e a mesma régua. Se as duas falharem, o problema é a meta para esta placa, e quem decide o que ceder é o responsável.

### Etapa 2 — O mundo inteiro

- **Entrega:** voar de qualquer ponto a qualquer ponto dos 200 × 200 km.
- **Gemini:** move o gerador para `packages/world-gen` sem Babylon, com teste provando saída idêntica à de hoje; grava por ladrilho, em paralelo e podendo retomar; escreve o carregador de ladrilhos; faz a regra "se algo na vista não carregou, abre a tela de carregamento"; decide a curvatura do planeta medindo com e sem (hoje raio de 60 km, só visual).
- **Conferência:** primeiro 100 ladrilhos sorteados, para medir tamanho e tempo. Só depois o mundo.
- **Passa se:** linha reta de 40 km na velocidade máxima do voo com 100 FPS de média e **nenhum quadro acima de 50 ms**; nenhum buraco no chão; atravessar a borda do mapa sem emenda; o mundo todo em até 60 GB.
- **Muda de rumo se:** a conta passar de 60 GB. Aí o chão perto vem de mapa de altura lido em tempo real e só o longe fica em malha gravada.

### Etapa 3 — Servidor do mundo e rede

- **Entrega:** dois jogos abertos, dois personagens se vendo, e a árvore cortada por um sumindo para o outro.
- **Gemini:** servidor C# com passo de 20 vezes por segundo, dados em vetores e sem criar objeto por passo; grade de vizinhança (perto a cada passo, longe 2 vezes por segundo, no máximo 200 personagens por tela); mensagens em FlatBuffers; porte com vetores (§3.3); entrada pelo navegador, passagem assinada, `PlaySession` e `grants` na API (§6.3); robôs de carga.
- **Conferência:** testes com vetores, teste com atraso de 150 ms e 2% de perda, e cliente adulterado tentando atravessar parede e correr demais.
- **Passa se:** com 2 jogos e **500 robôs** no mesmo PC, 99% dos passos do servidor ficam abaixo de 25 ms; o corte aparece no outro jogo em até 200 ms; o mesmo número de objeto está na mesma coordenada nos dois; o trapaceiro é corrigido sempre; cair e voltar não duplica nem perde item.
- **Para se:** passar de 25 ms depois de medir e otimizar. Aí se divide o mapa em regiões, um processo para cada, antes de seguir.

### Etapa 4 — O jogo de verdade

- **Entrega:** o critério do [loop principal](design-de-jogo/loop-principal.md): sair da praça, achar criatura, lutar, vencer, pegar item, ver a skill subir, morrer e voltar.
- **Gemini:** herói com as animações atuais, câmera, combate, coleta, inventário e criação em Slate, praça.
- **Passa se:** o responsável joga 30 minutos seguidos sem travar nem sair do jogo; todos os números batem com os GDDs pelos vetores; a régua de FPS da etapa 1 continua batendo em combate com 3 criaturas e 20 personagens em volta.

### Etapa 5 — Céu, clima, estações, água e som

- **Entrega:** dia, clima e estação reais, com o clima vindo do servidor, conforme [céu](design-de-jogo/ceu-e-clima-real.md), [estações](design-de-jogo/estacoes-e-duracao-real.md) e [vento](design-de-jogo/vento.md); mar, rios e lagos; trilha.
- **Passa se:** os cinco pontos fixos são aprovados pelo responsável em manhã, noite, chuva e inverno; a pior combinação mantém 100 FPS na régua; dois jogadores veem o mesmo tempo.

### Etapa 6 — Site novo, chat e limpeza

- **Entrega:** a §6.1 no ar e o 3D antigo removido.
- **Antes de apagar:** etapa 4 aprovada, gerador já fora do site (etapa 2) e a marca `web-3d-final` no git.
- **Passa se:** mudar o equipamento no site aparece no desktop em até 2 s e o contrário também; mensagem do site chega ao jogo e vice-versa; 100 trocas simultâneas de inventário pelos dois lados não duplicam nem perdem nada; os portões atuais do repositório passam.
- O chat e as telas de inventário não dependem da Unreal. **Podem andar em paralelo desde a etapa 2.**

### Etapa 7 — Muita gente e distribuição

- **Entrega:** servidor hospedado, instalador e atualização do jogo.
- **Passa se:** 1.000 e depois **3.000 robôs** espalhados pelo mundo, e 200 na mesma tela, com 99% dos passos abaixo de 40 ms e o jogo acima de 60 FPS na cena cheia; atualizar baixa só o que mudou.
- **Atenção:** o Azure Container Apps só lista HTTP e TCP na entrada. O servidor do mundo usa UDP e precisa de máquina própria. Isso custa dinheiro e é decisão do responsável, com preço levantado nessa hora.

### Etapa 8 — Jogo limitado na web

- **Entrega:** expedição de coleta (§6.2).
- **Passa se:** uma conta na web rende menos por hora que a mesma skill jogada no desktop; expedição e desktop nunca usam o mesmo ponto nem o mesmo personagem ao mesmo tempo; o limite por dia resiste a robô.

## 8. O que só o responsável faz

1. **Conta na Epic Games e aceite da licença da Unreal.** Grátis até US$ 1 milhão de receita por produto; depois, 5% do que passar.
2. **Instalar a Unreal 5.9** pelo Epic Games Launcher **0.132.0 ou mais novo**. A Epic avisa que versões anteriores podem instalar só parte da 5.9.
3. **Instalar o Visual Studio 2026** (18.0 ou mais novo), com "Desktop development with C++", "Game development with C++" e ".NET desktop development". Na 18.10 em diante, somar o conjunto v14.50 LTSC. Conferir na tela da Microsoft se a edição Community serve para você.
4. **Conferir espaço:** ~200 GB livres num SSD (estimativa minha, não é número da Epic).
5. **Atualizar o driver** da Arc B580 e **olhar a taxa do monitor** em Configurações de tela.
6. **Criar o repositório privado `covenant-jogo`** no GitHub. O Git LFS grátis tem 10 GiB, por isso o que se regrava por script fica fora do git.
7. **Pôr os dois prints de referência** e a comparação já feita do navegador (`lado-a-lado.png`) em `C:\covenant-jogo\referencias\` (fora do git) e manter `art-source/` acessível.
8. **Aprovar o visual** no fim das etapas 1, 4 e 5.
9. **Fechar Docker, navegador e outros programas** ao medir. O PC tem 32 GB, que é o recomendado pela Epic, e uma medição antiga mostrou só 6,4 GB livres.
10. **Decidir gasto** com hospedagem, modelos ou vegetação paga, se aparecer.

**Não depende desta migração:** o Kafka grátis da Aiven acaba em 16/01/2027. A produção atual precisa de um deploy com `KAFKA_ENABLED=false` antes disso ([doc 06](06-cache-redis-e-eventos-kafka.md) §2.1).

## 9. Riscos

| Risco | O que fazemos |
| :--- | :--- |
| **Unreal 6 sai sem Blueprints e sem Actors.** A Epic mantém a 5, mas não disse até quando. | Versão travada, zero Blueprint, regras no servidor, contas em `CovenantCore` sem nada da engine. O que se perderia é a camada de tela, não o jogo. |
| **Arc com Nanite.** Há relato de queda em outra Arc. | Etapa 0 testa isso antes de qualquer porte. |
| **Gemini não enxerga `.uasset`.** | Regra 1 da §4: tudo nasce de script. O Unreal MCP ajuda, mas é experimental, então nada depende só dele. |
| **Virar outro ciclo de remendo.** | Régua escrita antes, uma rodada de ajuste, e parada obrigatória. |
| **Modelos atuais não chegam no visual desejado.** | A etapa 1 mostra isso em separado. Refazer arte vira decisão, não surpresa. |
| **XeSS na 5.9.** A nota da versão 3.2.2 do plugin cita a 5.9, mas a lista de arquivos que vi ia até a 5.7. | Conferir na etapa 1. Sem ele, usar o TSR da própria Unreal. Os quadros gerados não contam na régua. |
| **Milhares na mesma tela.** Recorde de estúdio grande. | Meta de milhares no mundo e 200 por tela. |
| **Os dois lados divergirem** (API e servidor do mundo). | Um dono por dado, `grantId` único e vetores de teste. |

**O plano muda de rumo** nos pontos "Para se" e "Muda de rumo se" das etapas. Fora deles, dúvida de preferência não para o trabalho: escolha, anote em `ESTADO.md` e siga.

## 10. Texto para colar no Gemini

````text
Você vai executar a migração do Covenant para a Unreal Engine 5.9. Pegue a main mais nova do repositório covenant e leia inteiro o arquivo docs/43-plano-migracao-unreal.md. Se a pasta tiver mudança ou commit que ainda não foi enviado, não mexa: use uma cópia separada da main (git worktree). Esse documento é a ordem de trabalho e vale mais que o ADR-0001 e os docs 03, 29, 35, 39, 41 e 42. Leia também docs/30-guia-de-estilo-do-mundo.md, docs/40-regiao-fixa-e-horizonte-3d.md e docs/42-modo-vista.md.

Faça agora só a Etapa 0 e, se ela passar, a Etapa 1. Não comece a Etapa 2.

Antes de tudo:
- Confira o que já existe no meu PC: Unreal 5.9, Visual Studio 2026 com C++ para jogos, .NET 10, Node, espaço em disco, driver da Arc B580 e taxa do monitor. Me mostre uma lista do que falta. Não instale nada, não aceite licença e não gaste dinheiro sem eu dizer sim.
- Me diga em uma linha se achou trabalho não enviado no covenant.

Regras que não mudam:
- Trabalhe em C:\covenant-jogo, com a estrutura e as regras da seção 4. Copie essas regras para o AGENTS.md de lá.
- No repositório covenant, só crie arquivos novos em scripts/exportar-mundo/. Não toque no 3D do navegador.
- C++ sem Blueprint. Tudo que for material, malha ou mapa nasce de script e se refaz por comando.
- Recurso Experimental fica atrás de chave, desligado.
- Não traduza o código de apps/web/src/app/features/world-sandbox. Use o que a Unreal já tem.
- FPS só vale medido pelo medir.ps1, no jogo empacotado, em 1920x1080, sem quadro gerado. Nunca diga que o visual ficou bom: me mostre as cinco imagens lado a lado e eu decido.
- Siga a régua da Etapa 1 ao pé da letra. Só uma rodada de ajustes, sem cortar árvore nem distância. Se reprovar, pare e me conte.
- Se a sessão acabar no meio, deixe o próximo passo em ESTADO.md.

No fim da Etapa 0 e no fim da Etapa 1, me entregue nesta ordem:
1. Passou ou não passou.
2. A tabela da régua com os números medidos, incluindo o FPS sem XeSS/TSR.
3. As imagens das cinco câmeras ao lado do navegador e dos meus prints.
4. O comando para eu abrir e voar.
5. O que você não conseguiu conferir.

Comece pela lista do que falta no PC.
````

## 11. Fontes conferidas em 2026-12-28

- Unreal: [notas da 5.9](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-5-9-release-notes), [requisitos](https://dev.epicgames.com/documentation/unreal-engine/hardware-and-software-specifications-for-unreal-engine?lang=en-US) (Windows 11, 32 GB de RAM, 8 GB de vídeo; Lumen e Nanite aceitam Arc série A ou mais nova), [Visual Studio](https://dev.epicgames.com/documentation/unreal-engine/setting-up-visual-studio-development-environment-for-cplusplus-projects-in-unreal-engine?lang=en-US), [licença](https://www.unrealengine.com/en-US/license), [avisos da 5.9](https://forums.unrealengine.com/t/unreal-engine-5-9-released/2880274), [caminho até a Unreal 6](https://www.unrealengine.com/news/an-update-on-blueprints-and-the-path-to-ue6).
- Mundo: [Nanite em detalhe](https://dev.epicgames.com/documentation/unreal-engine/nanite-technical-details?lang=en-US), [Nanite Foliage, experimental](https://dev.epicgames.com/documentation/unreal-engine/nanite-foliage?lang=en-US), [Mesh Terrain, experimental](https://dev.epicgames.com/documentation/unreal-engine/mesh-terrain-in-unreal-engine?lang=en-US), [tamanhos do Landscape](https://dev.epicgames.com/documentation/unreal-engine/landscape-technical-guide-in-unreal-engine?lang=en-US), [Lumen Lite](https://www.unrealengine.com/news/unreal-engine-5-8-is-now-available), [glTF](https://dev.epicgames.com/documentation/unreal-engine/gltf-file-format-support-in-unreal-engine?lang=en-US).
- Gemini com a Unreal: [Unreal MCP, experimental](https://dev.epicgames.com/documentation/unreal-engine/unreal-mcp-in-unreal-editor?lang=en-US), [guia do Google para o Antigravity](https://developer.android.com/games/engines/unreal/unreal-mcp-antigravity).
- Placa: [XeSS](https://www.intel.com/content/www/us/en/developer/topic-technology/gamedev/xess.html), [versões do plugin](https://github.com/GameTechDev/XeSSUnrealPlugin/releases), [relato de queda na A750](https://forums.unrealengine.com/t/uefn-crash-nanite-visbuffer64-on-intel-arc-a750/2836629).
- Servidor: [suporte do .NET](https://dotnet.microsoft.com/en-us/platform/support/policy/dotnet-core), [GameNetworkingSockets](https://www.nuget.org/packages/GameNetworkingSockets), [entrada do Azure Container Apps](https://learn.microsoft.com/en-us/azure/container-apps/ingress-overview), [cota do Git LFS](https://docs.github.com/en/billing/concepts/product-billing/git-lfs).
- Plano B: [preços da Unity](https://unity.com/products/pricing-updates).
- FPS da B580 em jogos prontos e a comparação de todas as engines: levantamento de 27/12/2026, em documento privado do responsável.
