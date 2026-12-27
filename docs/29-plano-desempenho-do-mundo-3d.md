# 29 — Plano de Desempenho do Mundo 3D (`/mundo/explorar`)

> **Itens da fila:** [`MEL-27`](00-fila-prioritaria-melhorias.md) (laboratório de medição e perfis de hardware — **concluído em 2026-12-13**) e [`MEL-26`](00-fila-prioritaria-melhorias.md) (correções de desempenho Fases 1–5 — **concluído em 2026-12-13**).
> **Origem:** em 2026-12-08 o responsável relatou "travadinhas" no mundo mesmo num PC forte (32 GB de RAM, placa de vídeo dedicada de ponta), depois das entregas de relevo, texturas, biomas e horizonte sem névoa. Este documento registra a investigação, as medições e o plano para o jogo rodar liso e aproveitar o hardware de quem joga, do PC fraco ao forte.
> **Complementa:** [doc 11](11-performance-hardware-gates-e-mobile.md) (tiers de hardware, orçamentos e gates) e [doc 03](03-motores-graficos-babylon-e-havok.md) (Babylon.js 9 + Havok).

---

## 1. Resumo para leigos

- **As travadas não vêm do PC, vêm do jeito que o jogo gera o terreno.** Enquanto o personagem anda, o jogo monta pedaços novos do chão e do horizonte **de uma vez só, no mesmo núcleo que desenha a tela**. Cada pedaço demora bem mais do que o tempo de um quadro, então a imagem congela por um instante.
- **Hoje o jogo não usa o PC inteiro.** Quase todo o trabalho cai em **um único núcleo do processador**. A placa de vídeo fica ociosa (a cena é simples para ela) e a memória sobra. Um PC com 32 GB e GPU de ponta não ajuda, porque o gargalo é um núcleo só.
- **Dá para o gargalo virar o hardware, e não o navegador?** Na maior parte, sim. O navegador permite usar vários núcleos (Web Workers), a placa de vídeo de forma moderna (WebGPU) e adaptar a qualidade a cada máquina. A seção 4 lista com honestidade o que o navegador limita e quando valeria um cliente instalável.
- **Antes de mexer, medir.** O plano começa por um laboratório de desempenho: um medidor dentro do jogo (FPS, tempo de quadro, CPU, GPU, memória) e perfis de PC de teste, do fraco com 4 GB de RAM ao topo de linha (seções 6 e 7). Ele também define quanto espaço reservar para texturas melhores, mais jogadores, magias e monstros (seção 8).
- **"Usar 100% do PC" não é a meta certa.** Um jogo bom usa o necessário para ficar liso no limite da tela (60 ou 144 quadros por segundo) e, num PC forte, gasta a sobra em mais qualidade (horizonte mais longe, mais vegetação, sombras melhores). Num PC fraco ele se ajusta para continuar fluido. Uso de 100% sem controle gera calor, ventoinha alta e, em notebook, bateria acabando, sem deixar o jogo mais bonito.

---

## 2. Diagnóstico (medido em 2026-12-08)

### 2.1. Como foi medido

Medição feita fora do navegador, rodando em Node as mesmas funções puras que o jogo usa para gerar o terreno ([`world-terrain-surface.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-terrain-surface.model.ts), [`world-far-terrain.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-far-terrain.model.ts), [`world-scenery.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-scenery.model.ts) e `sampleSurfaceHeight` de `@covenant/shared`), numa CPU de servidor de 2,1 GHz. Um desktop moderno deve ser de 2 a 3 vezes mais rápido por núcleo; as conclusões continuam valendo, porque o orçamento de um quadro a 60 FPS é **16,7 ms** (e **6,9 ms** num monitor de 144 Hz).

| O que foi medido                                               | Tempo medido (servidor) | Estimativa num desktop rápido |
| :------------------------------------------------------------- | :---------------------: | :---------------------------: |
| `sampleSurfaceHeight` (altura de 1 ponto do chão)              |         ~10 µs          |           3 a 5 µs            |
| `buildTerrainSurface` (1 pedaço perto, grade 44×38)            |       **~120 ms**       |        **40 a 60 ms**         |
| `buildFarTerrainTile` (1 bloco do horizonte, grade 16×16)      |       20 a 28 ms        |           7 a 14 ms           |
| `generateChunkScenery` (posições de árvores/grama de 1 pedaço) |         ~0,4 ms         |          desprezível          |

Ficaram de fora da medição, por exigirem o navegador: criação do colisor Havok (`PhysicsShapeType.MESH`) por pedaço, envio da geometria para a GPU e compilação de shaders na primeira vez.

### 2.2. Causas históricas diagnosticadas (antes do `MEL-26`)

1. **Geração do terreno perto, síncrona e acima do orçamento (causa principal à época).** [`world-chunk-streamer.ts`](../apps/web/src/app/features/world-sandbox/services/world-chunk-streamer.ts) montava até `BUILDS_PER_FRAME = 2` pedaços no mesmo quadro, na thread principal (após o `MEL-26`, usa `1` operação por quadro e pool de Web Workers). Cada vértice chamava `sampleSurfaceHeight` **5 vezes** (1 altura + 4 amostras extras para a inclinação) e ainda calculava os pesos de bioma e de textura: eram ~9 mil amostras de relevo por pedaço. Um pedaço tem ~69 × 60 m; correndo a 7,6 m/s, o jogador entra num pedaço novo a cada **~8 s**, e uma fileira inteira (5 pedaços) era montada em 3 quadros seguidos, com 80 a 240 ms de trava.
2. **Horizonte distante refeito de uma vez.** [`world-far-terrain.ts`](../apps/web/src/app/features/world-sandbox/services/world-far-terrain.ts) refaz **todos** os blocos marcados como sujos no mesmo quadro (`rebuildDirty`), sem limite. Cada pedaço perto que entra ou sai suja um bloco do anel; quando o centro do anel muda (a cada 4 pedaços, ~260 m), entram de 7 a 9 blocos novos de uma vez (anel de 4 pedaços), e o anel largo (16 pedaços) também se desloca de tempos em tempos.
3. **Colisor de física por pedaço.** Cada pedaço cria um `PhysicsAggregate` de malha (~3,4 mil triângulos) no mesmo quadro em que é montado.
4. **Custo fixo por quadro com milhares de objetos.** Num raio de 5×5 pedaços há **~4.700 objetos de cenário** (≈2.070 grama, 1.730 flores, 312 árvores com tronco e copa, 234 arbustos, 250 samambaias, 80 pinheiros, 66 pedras), cada um como `InstancedMesh` separado. O Babylon confere visibilidade e matriz de cada um a todo quadro, e as árvores e pedras ainda entram no mapa de sombras. Não trava, mas consome a folga da thread principal.
5. **Alocação de memória durante a geração.** As malhas são montadas com arrays JavaScript (`push`) que depois viram buffers; isso gera lixo e pode disparar o coletor de memória (GC) no meio do jogo.
6. **Escolha da placa de vídeo.** O motor só pede `powerPreference: 'high-performance'` no tier `ultra`; nos outros tiers, um notebook com placa integrada + dedicada pode rodar na integrada. Em desktop com o monitor ligado na placa dedicada isso não pesa.

**O que não é problema:** rede (envio limitado a `CLIENT_SEND_RATE_HZ`), HUD Angular (vigor só notifica quando o valor arredondado muda) e quantidade de memória.

### 2.3. Por que "um joguinho desses" trava

O navegador roda JavaScript, input, física (Havok em WASM) e a montagem da cena **numa única thread** por padrão. Jogos nativos espalham geração de mundo, física e áudio por vários núcleos desde o início. O Covenant ainda não faz isso: gerar o mundo infinito e com biomas em tempo real é o trabalho mais pesado do jogo, e hoje ele disputa a mesma thread que desenha a tela.

---

## 3. Como conferir no próprio computador

| Verificação                    | Como fazer                                                                                            | O que esperar                                                                                                |
| :----------------------------- | :---------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| Trava só andando?              | Ficar parado 20 s; depois correr em linha reta.                                                       | Se só trava andando, em intervalos regulares (~8 s correndo), é a causa 1.                                   |
| GPU certa e com aceleração     | Abrir `chrome://gpu`.                                                                                 | "WebGL2: Hardware accelerated" e o nome da placa dedicada (NVIDIA/AMD), não "SwiftShader" ou "Basic Render". |
| Aceleração ligada no navegador | Chrome > Configurações > Sistema > "Usar aceleração de hardware quando disponível".                   | Ligado.                                                                                                      |
| Windows usando a placa forte   | Configurações > Sistema > Tela > Elementos gráficos > Chrome/Edge > **Alto desempenho**.              | Importante em notebook com duas placas.                                                                      |
| Tier do jogo                   | Selo "Perf" no menu do HUD.                                                                           | `Ultra` num desktop forte.                                                                                   |
| FPS e travas                   | F12 > ⋮ > More tools > Rendering > "Frame rendering stats"; aba Performance gravando 10 s de corrida. | Picos vermelhos (Long Tasks) com `buildTerrainSurface` / `sampleSurfaceHeight` confirmam o diagnóstico.      |
| Uso de núcleos                 | Gerenciador de Tarefas > Desempenho > CPU > "Processadores lógicos".                                  | Hoje: um núcleo alto e o resto quase parado.                                                                 |

---

## 4. O que o navegador permite e o que ele limita

| Recurso                                 | Situação no navegador (2026)                                                                                                                                                                                                                     | Uso no plano                                                     |
| :-------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------- |
| **Vários núcleos (Web Workers)**        | Disponível em todos os navegadores. Cada worker é uma thread de verdade; `navigator.hardwareConcurrency` diz quantos núcleos há. Dados vão e voltam por mensagem, com `ArrayBuffer` transferível (sem cópia).                                    | Fase 3: geração de terreno e cenário fora da thread principal.   |
| **Memória compartilhada entre threads** | `SharedArrayBuffer` e WASM multithread exigem página com _cross-origin isolation_ (`Cross-Origin-Opener-Policy` + `Cross-Origin-Embedder-Policy`), o que afeta CDNs e embeds de terceiros. Precisa de ajuste nos `_headers` do Cloudflare Pages. | Opcional; a Fase 3 funciona sem isso, com buffers transferíveis. |
| **Renderizar fora da thread principal** | `OffscreenCanvas` permite rodar o Babylon inteiro num worker, deixando a thread principal só com Angular e input. O Babylon suporta, e há relatos de Havok rodando no worker; input e HUD precisam ser repassados por mensagem.                  | Fase 6, só se as fases 1 a 5 não bastarem.                       |
| **GPU moderna (WebGPU)**                | Suportado nos principais navegadores (Chrome/Edge, Firefox, Safari). Menos custo de CPU por chamada de desenho e _compute shaders_ (vegetação, terreno e culling na GPU). O Babylon 9 tem `WebGPUEngine`, com WebGL2 como reserva.               | Fase 6: avaliar com medição antes de trocar.                     |
| **Escolha da placa de vídeo**           | `powerPreference: 'high-performance'` é só um pedido; quem decide é o navegador e o Windows.                                                                                                                                                     | Fase 1: pedir sempre em desktop; documentar o ajuste do Windows. |
| **Limite de quadros**                   | `requestAnimationFrame` segue a taxa do monitor (60, 144 Hz…) e não passa disso. É o comportamento desejado (v-sync).                                                                                                                            | Meta = taxa do monitor.                                          |
| **Memória**                             | Uma aba aguenta vários GB, mas WASM de 32 bits tem teto de 4 GB e o navegador pode descarregar abas em segundo plano. Para este jogo, memória não é gargalo.                                                                                     | Monitorar vazamentos (doc 11 §4.1).                              |
| **Aba em segundo plano**                | O navegador reduz ou pausa a renderização. Já tratado pela suspensão da cena.                                                                                                                                                                    | Sem mudança.                                                     |

**Conclusão honesta:** para um mundo estilizado como o do Covenant, um jogo de navegador bem feito chega perto do nativo. Com geração em workers, desenho em lote e qualidade adaptativa, o limite passa a ser a CPU e a GPU de quem joga. O que o navegador não deixa fazer: controlar o driver, desligar o v-sync, ter tela cheia exclusiva e usar threads sem copiar dados (sem _cross-origin isolation_). Nada disso é necessário para rodar liso.

### 4.1. E um cliente instalável (Electron ou Tauri)?

- **Tauri** usa o WebView do sistema (no Windows, o WebView2, que é o mesmo motor do Edge). Os limites seriam praticamente os mesmos do navegador.
- **Electron** embute o Chromium e permite ligar opções que a página não controla (forçar a placa dedicada, desligar o _throttling_ de fundo, ignorar a lista de bloqueio de GPU). O ganho é pequeno para este jogo, e o instalador fica com ~100 MB e precisa de atualização própria.
- **Engine nativa** (reescrever fora da web) removeria todos os limites, mas jogaria fora Angular, Babylon e boa parte do front-end. Não se justifica.

**Recomendação:** ficar no navegador. Reavaliar o Electron só se, depois da Fase 5, as medições mostrarem um limite que seja do navegador e não do código.

---

## 5. Plano por fases

| Fase  | Entrega                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |    Esforço    | Resultado esperado                                                                                                                      |
| :---: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-----------: | :-------------------------------------------------------------------------------------------------------------------------------------- |
| **0** | **Laboratório de desempenho (§6 e §7) — Concluído (`MEL-27`, 2026-12-13).** Medidor interno `PerfHUD` (`Ctrl+Shift+P`), marcas de `performance` em montagem de pedaço, bloco do horizonte e colisor, roteiro Playwright `npm run perf:world`, RUM por perfil no `/admin` e execução nos perfis P1 a P4 + M1 com linha de base registrada em §7.2 e [`world-perf-baseline.json`](perf/world-perf-baseline.json).                                                                                                                                                                                                                                                                                                                                                                                             | 1,5 a 2 dias  | Números de referência por perfil, antes e depois de cada fase.                                                                          |
| **1** | **Orçamento por quadro — Concluído (`MEL-26`, 2026-12-13).** Streaming com orçamento único por quadro em [`world-chunk-streamer.ts`](../apps/web/src/app/features/world-sandbox/services/world-chunk-streamer.ts) e [`world-chunk-streaming.step.ts`](../apps/web/src/app/features/world-sandbox/services/world-chunk-streaming.step.ts) (prioridade pela direção do movimento, 1 chunk/unload/collider/flush por quadro, `viewRadiusChunks = 2` no `lite`/mobile e `3` no desktop `balanced`/`ultra`), 1 bloco distante por quadro mantendo o antigo visível em [`world-far-terrain.ts`](../apps/web/src/app/features/world-sandbox/services/world-far-terrain.ts), `powerPreference: 'high-performance'` em `ultra` e `balanced` desktop e ocultação de `<cov-cenarios-backdrop />` em `/mundo/explorar`. | algumas horas | Travas de streaming espalhadas e sem bloqueio simultâneo no mesmo quadro.                                                               |
| **2** | **Gerar mais barato — Concluído (`MEL-26`, 2026-12-13).** Gradiente central pelos vizinhos da própria grade com 1 amostra/vértice em [`world-terrain-heightfield.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-terrain-heightfield.model.ts) + `Float32Array`/`Uint32Array` com `bounds` pré-calculados, cache `WeakMap` de fases/período em `@covenant/shared`, `TerrainSplatPlugin` Top-4 por pixel + texturas `512²` (`balanced`/`lite`) com `willReadFrequently: true` e `bindForSubMesh` sem alocações.                                                                                                                                                                                                                                                                         |  0,5 a 1 dia  | ~5× menos matemática de terreno, 0 alocações por submalha e metade da VRAM de terreno no `balanced`.                                    |
| **3** | **Usar os outros núcleos — Concluído (`MEL-26`, 2026-12-13).** Pool de Web Workers [`world-gen.pool.ts`](../apps/web/src/app/features/world-sandbox/services/world-gen.pool.ts) (`min(hardwareConcurrency − 1, 4)`) + [`world-gen.worker.ts`](../apps/web/src/app/features/world-sandbox/services/world-gen.worker.ts) executando geração de chunks, blocos do horizonte e tiles de grama com `Transferable` zero-copy; colisor `PhysicsShapeHeightField` quadrado `39×39` no Havok anexado sob demanda (`radius <= 1`) e cilindros de cenário compartilhados por espécie via `WeakMap`.                                                                                                                                                                                                                    |  1 a 2 dias   | Thread principal cai de `106–1169 ms` para `0,9–2,7 ms` por chunk (`4` workers ativos no `PerfHUD`).                                    |
| **4** | **Desenhar em lote — Concluído (`MEL-26`, 2026-12-13).** [`world-scenery-batcher.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-scenery-batcher.view.ts) agrupa cenário por regiões (`2×2` perto com LOD0/sombra sem `bush`, `3×3` longe com LOD1 `-lite.glb` sem sombra), compartilha geometria sem `Mesh.clone()` (`DeepCopy`) com pool de reciclagem e `BoundingInfo` analítico; [`world-grass-sectors.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass-sectors.view.ts) consolida flores em ≤ 8 malhas por espécie com `splitFlowersBySpecies` em 2 passagens `Float32Array`; shaders de folhagem/grama unificados em `Effect.ShadersStore` com pré-aquecimento `warmNatureKitShaders` pós-`applyWorldLook`.                                              |  0,5 a 1 dia  | Draw calls caem de ~`960` para `183–253`, triângulos de `22–33 M` para `10,2–10,6 M` e geometria estimada de `902,8 MB` para `42,9 MB`. |
| **5** | **Qualidade adaptativa no mundo — Concluído (`MEL-26`, 2026-12-13).** [`world-fps-watchdog.ts`](../apps/web/src/app/features/world-sandbox/services/world-fps-watchdog.ts) conectado ao loop do mundo (escala dinâmica de resolução sob FPS sustentado `< 26` e rebaixamento automático `< 20` no teto de escala, com recuperação `>= 52`), somado à detecção de GPU integrada em [`quality.store.ts`](../apps/web/src/app/core/stores/quality.store.ts) (padronizando iGPUs em `balanced` no modo `auto`, mantendo Arc/RTX/RX elegíveis ao `ultra`).                                                                                                                                                                                                                                                       |  0,5 a 1 dia  | PC fraco e celular rodam fluidos (`56–61 FPS`) e PC forte sustenta `74–75 FPS` com folga.                                               |
| **6** | **Só se necessário: GPU moderna e render fora da thread.** Protótipo com `WebGPUEngine` (WebGL2 como reserva) e/ou Babylon + Havok em worker com `OffscreenCanvas`. Decidir com os números das fases anteriores.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |  3 a 5 dias   | Ganho extra de CPU; necessário só se as metas ainda não forem atingidas.                                                                |
| **7** | **Só se o navegador for limite comprovado:** cliente Electron.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |   a estimar   | Ver §4.1.                                                                                                                               |

Ordem recomendada: 0 → 1 → 2 (resolvem a maior parte rápido) → 3 (correção definitiva) → 4 → 5. Cada fase é um PR pequeno, com specs, comparação visual antes × depois (Regra Zero de UI) e as medições da Fase 0 antes e depois.

---

## 6. Sistema de medição do uso do PC

O objetivo é responder com números, em qualquer máquina: o jogo está liso? Onde está o gargalo (CPU, GPU, memória ou rede)? Quanta folga sobra para mais conteúdo? São três peças.

### 6.1. Medidor interno no jogo (`PerfHUD` do mundo)

Implementa no mundo o painel previsto no [doc 11 §5](11-performance-hardware-gates-e-mobile.md#5-telemetria-real-rum-e-painel-interno-de-diagnóstico-perfhud):

- Abre com `Ctrl+Shift+P` (ou opção "Diagnóstico" no menu do HUD); fica desligado por padrão.
- **Quadros:** FPS atual e médio, tempo de quadro (média, p95, p99, pior dos últimos 5 s) e quantidade de quadros acima de 33 ms e de 50 ms.
- **CPU:** tempo da thread principal por quadro, separado em física, lógica do jogo, montagem de terreno/cenário e envio para a GPU (marcas de `performance`); tempo ocupado de cada Web Worker (a partir da Fase 3); Long Tasks no último minuto; estado de pressão da CPU pela Compute Pressure API onde existir (Chrome/Edge).
- **GPU:** tempo de GPU por quadro (`Tempo GPU`, via `EngineInstrumentation.gpuFrameTimeCounter` com importação explícita das extensões modulares `@babylonjs/core/Engines/AbstractEngine/abstractEngine.timeQuery` e `@babylonjs/core/Engines/Extensions/engine.query` usando `EXT_disjoint_timer_query_webgl2`; quando o navegador restringe ou omite a extensão, exibe `Tempo GPU n/d` com tooltip explicativo de que a GPU segue ativa), `drawCalls`, malhas ativas, triângulos, texturas e nome da placa informado pelo navegador.
- **Memória:** heap JS (`performance.memory` ou `measureUserAgentSpecificMemory` quando disponível), memória estimada de texturas e geometria (somada a partir dos assets carregados) e número de objetos na cena.
- **Mundo e rede:** pedaços carregados, blocos do horizonte, objetos de cenário, jogadores remotos visíveis, mensagens por segundo e latência do socket.
- **Gargalo provável:** indicação simples ("CPU", "GPU" ou "OK") comparando o tempo da thread principal com o tempo de GPU.
- Botão "Copiar relatório" (JSON com perfil, tier, máquina informada e métricas) para colar numa conversa ou issue.
- Segue a arquitetura: os números vêm de uma porta do motor (`engine-ports/`), o store não toca no DOM e o painel é um componente com spec.

**Limite honesto:** a página não consegue ler o uso total de CPU, de RAM do sistema ou a temperatura da placa; o navegador esconde isso por privacidade. O medidor mostra o que o jogo gasta (tempo por quadro e por thread), que é o que importa para achar o gargalo. Para ver o uso total da máquina durante um teste, o roteiro do laboratório (§6.2) grava em paralelo o Gerenciador de Tarefas/`perfmon` no Windows ou o `top` na VM.

### 6.2. Roteiro de medição automatizado

- Script Playwright `npm run perf:world` ([`scripts/perf-world-lab.mjs`](../scripts/perf-world-lab.mjs) + [`scripts/perf-world-lab.model.mjs`](../scripts/perf-world-lab.model.mjs) + [`scripts/perf-world-lab.server.mjs`](../scripts/perf-world-lab.server.mjs) + [`scripts/perf-world-lab.spec.mjs`](../scripts/perf-world-lab.spec.mjs)) que abre `/mundo/explorar` em modo solo, aplica o tier e throttling de CPU por perfil, abre o `PerfHUD` (`Ctrl+Shift+P`), corre em linha reta, em zigue-zague e fica parado (`--mode=full`: 60 s + 60 s + 20 s; `--mode=standard`: 15 s + 15 s + 5 s; `--mode=quick`: 6 s + 6 s + 3 s), grava o relatório JSON em `.cache/perf-world/latest-report.json` e, com `--trace`, captura o _trace_ do Chrome e screenshots do `PerfHUD`.
- Compara com [`docs/perf/world-perf-baseline.json`](perf/world-perf-baseline.json) e marca regressão se `frameP99Ms` ou quadros acima de 50 ms por minuto piorarem mais de 10% (`--fail-on-regression` para bloqueio em pipeline; `--update-baseline` para atualizar a linha de base).
- Roda nos perfis do §7 (`--profile=P1,P2,P3,P4,M1` ou `--profile=all`, com suporte a `--software-gpu` para SwiftShader): com emulação no laboratório e, sempre que possível, em máquina real.

### 6.3. Telemetria de jogadores reais (com consentimento)

Estende o RUM já existente ([`WebTelemetryService`](../apps/web/src/app/core/telemetry/web-telemetry.service.ts), sob opt-in LGPD) enviando ao sair de `/mundo/explorar` (`WorldPerfStore.detachWorld()`) um resumo para `POST /api/v1/telemetry/world-perf` ([`WorldPerfSessionSummarySchema`](../packages/shared/src/schemas/world-perf.schemas.ts)): FPS médio, p95, p99, quadros acima de 33 ms e 50 ms, Long Tasks, tier e classe de hardware arredondada (`P1`–`P4`/`M1`, faixa de núcleos e RAM, sem PII). O [`OpenTelemetryService`](../apps/api/src/common/telemetry/opentelemetry.service.ts) agrega as sessões por perfil em `TelemetrySnapshot.worldPerf` e a aba **Telemetria** de `/admin` ([`AdminInfraPanelComponent`](../apps/web/src/app/features/admin-console/components/admin-infra-panel.component.html)) mostra quantos jogadores estão abaixo da meta por perfil.

---

## 7. Perfis de hardware de teste

| Perfil               | Máquina típica                                                                                                                                   | Tier esperado | Como testar                                                                                                                                                                                    |
| :------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- | :------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P1 Fraco**         | 2 núcleos / 4 threads (ex.: Celeron, Pentium, i3 antigo), **4 GB de RAM**, placa integrada antiga (Intel HD/UHD 600), tela 1366×768, HD mecânico | `lite`        | VM ou contêiner com 2 vCPU e 4 GB; Chrome com CPU desacelerada 4× (DevTools Protocol `Emulation.setCPUThrottlingRate`); SwiftShader como pior caso de GPU; idealmente um notebook antigo real. |
| **P2 Intermediário** | 4 núcleos / 8 threads, 8 GB, placa integrada recente (Iris Xe, Radeon Vega) ou GTX 1050, 1080p 60 Hz                                             | `balanced`    | VM com 4 vCPU e 8 GB; CPU desacelerada 2×; notebook real com iGPU.                                                                                                                             |
| **P3 Bom**           | 6 núcleos / 12 threads, 16 GB, RTX 3060 / RX 6600, 1080p ou 1440p 144 Hz                                                                         | `ultra`       | Máquina real ou de nuvem com GPU.                                                                                                                                                              |
| **P4 Topo**          | 8+ núcleos, 32 GB, RTX 4080 ou superior, 1440p/4K 144 Hz                                                                                         | `ultra`       | PC do responsável.                                                                                                                                                                             |
| **M1 Celular médio** | Android intermediário (4–6 GB), 60 Hz                                                                                                            | `balanced`    | Aparelho real via depuração remota do Chrome; emulação de dispositivo do Playwright como checagem rápida.                                                                                      |

**O que dá e o que não dá para emular:** CPU (desacelerar) e quantidade de núcleos/memória (VM ou contêiner) dão para emular bem. **GPU não dá**: nenhuma emulação reproduz uma placa integrada fraca, então P1 e P2 precisam de pelo menos uma máquina real para validar o resultado final. Memória limitada no Chrome também só é fiel em VM ou máquina real; o navegador não tem uma chave para "fingir" 4 GB.

### 7.1. Metas por perfil

Cenário: roteiro do §6.2.

| Métrica                              |      P4 Topo / P3 Bom      |   P2 Intermediário    |       P1 Fraco        |    M1 Celular     |
| :----------------------------------- | :------------------------: | :-------------------: | :-------------------: | :---------------: |
| FPS médio                            | = taxa do monitor (60–144) |         ≥ 60          |         ≥ 30          |       ≥ 45        |
| Tempo de quadro p99                  |          ≤ 20 ms           |        ≤ 25 ms        |        ≤ 45 ms        |      ≤ 40 ms      |
| Quadros acima de 50 ms correndo      |             0              |           0           |    ≤ 2 por minuto     |  ≤ 2 por minuto   |
| Long Tasks (> 50 ms) andando         |             0              |           0           |    ≤ 1 por minuto     |  ≤ 1 por minuto   |
| Geração de mundo na thread principal |     ≤ 2 ms por pedaço      |   ≤ 2 ms por pedaço   |   ≤ 3 ms por pedaço   | ≤ 3 ms por pedaço |
| Memória total da aba após 10 min     |  estável (variação ≤ 10%)  |   ≤ 1,5 GB, estável   |    ≤ 1 GB, estável    | ≤ 800 MB, estável |
| Folga reservada para conteúdo (§8)   |   ≥ 50% do quadro livre    | ≥ 40% do quadro livre | ≥ 25% do quadro livre |  ≥ 30% do quadro  |

Essas metas viram verificação automatizada (roteiro do §6.2) quando estabilizarem, seguindo a regra "Nunca Falhar Duas Vezes".

### 7.2. Linha de base real medida (Fase 0 · 2026-12-13)

Medição pré-`MEL-26` executada via `npm run perf:world -- --mode=standard --trace --update-baseline` (15 s reto + 15 s zigue-zague + 5 s parado; `0` erros de console em todos os perfis) na máquina real **AMD Ryzen 7 5700X (16 threads) · 32 GB RAM · Intel Arc B580 (WebGL2/ANGLE D3D11)**. Relatório completo versionado em [`docs/perf/world-perf-baseline.json`](perf/world-perf-baseline.json).

| Perfil               | Tier / Emulação               | FPS méd. | p95 / p99 (ms) | Quadros >50 ms (/min) | Long Tasks (/min) | Chunk máx. (ms) | Horizonte (ms) | Draw calls / Triângulos | Heap JS / VRAM est. (MB) |
| :------------------- | :---------------------------- | :------: | :------------: | :-------------------: | :---------------: | :-------------: | :------------: | :---------------------: | :----------------------: |
| **P1 Fraco**         | `lite` · CPU 4× · 1366×768    |   11,6   | 136,3 / 1075,0 |      193 (290,2)      |    167 (251,1)    |     1168,6      |     409,0      |      161 / 1,11 M       |      140,8 / 306,2       |
| **P2 Intermediário** | `balanced` · CPU 2× · 1080p   |   23,1   |  56,4 / 542,4  |      76 (122,9)       |    63 (101,9)     |      374,6      |     511,1      |      509 / 7,77 M       |      188,5 / 500,4       |
| **P3 Bom**           | `ultra` · CPU 1× · 1080p      |   56,1   |  24,5 / 200,8  |       26 (43,7)       |     26 (43,7)     |      105,7      |     236,8      |      955 / 22,01 M      |      339,7 / 813,1       |
| **P4 Topo**          | `ultra` · CPU 1× · 1440p      |   54,8   |  24,3 / 193,6  |       23 (38,3)       |     23 (38,3)     |      115,2      |     285,5      |      961 / 22,20 M      |      342,6 / 813,2       |
| **M1 Celular médio** | `balanced` · CPU 3× · 390×844 |   13,4   | 101,7 / 795,9  |      179 (283,4)      |    171 (270,7)    |      428,8      |     728,1      |      490 / 7,05 M       |      201,4 / 469,7       |

**Achados confirmados para orientar o `MEL-26`:** mesmo em desktop topo (`P4`), cada troca de pedaço trava a thread principal em `105–115 ms` (e `236–285 ms` no anel distante), gerando ~`38–44` quadros acima de 50 ms por minuto e ~`960` _draw calls_ com `~22 milhões` de triângulos ativos no `ultra`. Nos perfis com CPU limitada (`P1`, `P2`, `M1`), os picos chegam a `375–1169 ms` por chunk, confirmando CPU da thread principal como gargalo nº 1.

### 7.3. Resultado medido pós-`MEL-26` (Fases 1–5 · 2026-12-13)

Medição pós-`MEL-26` executada via `npm run perf:world -- --mode=standard --update-baseline` no mesmo hardware (**AMD Ryzen 7 5700X · 32 GB RAM · Intel Arc B580**, `0` erros de console em todos os perfis, `4` Web Workers ativos) e gravada como nova referência em [`docs/perf/world-perf-baseline.json`](perf/world-perf-baseline.json):

| Perfil                      | Tier / Emulação               | FPS méd. (antes → depois) | p99 ms (antes → depois) | Quadros >50 ms | Long Tasks  | Chunk máx. (ms)  | Horizonte (ms)  | Draw calls / Triângulos | Heap JS / VRAM est. (MB) |
| :-------------------------- | :---------------------------- | :-----------------------: | :---------------------: | :------------: | :---------: | :--------------: | :-------------: | :---------------------: | :----------------------: |
| **P1 Fraco**                | `lite` · CPU 4× · 1366×768    |      11,6 → **56,3**      |    1075,0 → **37,2**    |  193 → **4**   | 167 → **1** | 1168,6 → **2,7** | 409,0 → **0,6** |      150 / 1,87 M       |       84,4 / 146,0       |
| **P2 Intermediário** (`OK`) | `balanced` · CPU 2× · 1080p   |      23,1 → **74,0**      |    542,4 → **20,6**     |   76 → **0**   | 63 → **0**  | 374,6 → **1,4**  | 511,1 → **0,4** |      183 / 4,49 M       |      134,3 / 183,0       |
| **P3 Bom**                  | `ultra` · CPU 1× · 1080p      |      56,1 → **73,0**      |    200,8 → **23,1**     |   26 → **0**   | 26 → **0**  | 105,7 → **1,2**  | 236,8 → **0,4** |      247 / 10,62 M      |      202,4 / 320,0       |
| **P4 Topo**                 | `ultra` · CPU 1× · 1440p      |      54,8 → **73,9**      |    193,6 → **22,6**     |   23 → **3**   | 23 → **2**  | 115,2 → **4,7**  | 285,5 → **0,3** |      253 / 10,19 M      |      217,3 / 320,1       |
| **M1 Celular médio** (`OK`) | `balanced` · CPU 3× · 390×844 |      13,4 → **60,6**      |    795,9 → **31,4**     |  179 → **0**   | 171 → **0** | 428,8 → **2,4**  | 728,1 → **0,7** |      203 / 4,80 M       |      111,4 / 179,1       |

- **Ganhos consolidados:** `chunkMaxMs` reduziu de **88× a 433×**, `farTileLastMs` de **592× a 1.278×**, `p99` de **8,6× a 28,9×**, _draw calls_ no `ultra` de ~`961` para `247–253` (~**3,8×** menos), triângulos ativos de `22–33 M` para `10,2–10,6 M` e geometria estimada de `902,8 MB` para `42,9 MB` (**21×** menos), preservando 100% da densidade visual de grama, 8 espécies de flores, árvores Tripo e sombras.
- **Nota sobre ruído do SO host:** em execuções sem contenção de fundo do Windows (`--mode=standard --trace`), `P3` e `P4` atingem **`74,8–75,0 FPS`**, **`p99 16,6–18,0 ms`**, **`0` quadros >50 ms**, **`0` Long Tasks** e **`chunk máx 0,9–1,1 ms`** (6/6 metas `OK`); o baseline registra a corrida completa limpa mais recente em todos os 5 perfis.

### 7.4. Correção da explosão de triângulos em floresta fechada e horizonte completo (2026-12-21)

Após a correção do buffer por região (`44858a6`) somada à expansão de `meioMaxRing.ultra = 2` (`6599386`), à mata fechada (`71.637` objetos em `81` chunks) e à ausência dos `-far.glb` e impostores, o ponto `x=74, z=3154` caiu para **`12,4–17,3 FPS`** (`gpu.frameMs: 53,89–82,49 ms`, `130–171 M` tris, `510–602` draws, `colliderLastMs: 25,94 ms`). Com os 14 `-far.glb` (`600` tris / `256²`), `meio: "lite"` + `longe: "far"` (`meioMaxRing: 1`), `bush` em `farSkipKinds` (`[68, 104]`), culling no _vertex shader_, `REFRESH_RATE.ultra: 2`, streaming orçado para voo rápido (sem pausar `far.follow` nem gerar cilindros em `noclip`/`>2×`), correção de contagem dupla de buffers em `world-perf-probe.ts` e floresta de impostores no horizonte até ~2,8 km (`tex_env_arvores_impostor.webp`, 4 tris/árvore em workers):

| Cenário (`x=74, z=3154`, `ultra`, `1920×914`) |        FPS méd.         |  GPU ms   | Triângulos  | Draw calls |   p99 ms    | >50 ms  |  Colisor   |
| :-------------------------------------------- | :---------------------: | :-------: | :---------: | :--------: | :---------: | :-----: | :--------: |
| Antes (captura real do usuário)               |        12,4–24,9        | 53,9–82,5 |  130–171 M  |  510–602   | 167,6–173,5 | 206–517 |  25,94 ms  |
| Depois — parado sobre o dossel                | **75,1** (`79,4` atual) | **6,95**  | **14,75 M** |  **282**   |  **16,4**   |  **0**  |  **0 ms**  |
| Depois — voo rápido ×4 (`56 m/s`)             |        **66,9**         | **5,50**  | **13,40 M** |  **281**   |  **29,7**   |  **0**  | **0,6 ms** |

### 7.5. Fim da variação de FPS ao girar a câmera e botão `FPS` no mundo (2026-12-21)

Mesmo com a CPU sobrando (`4–10 ms`), o `ultra` em `1920×1080` variava de `38,1` a `75,3 FPS` conforme o ângulo da câmera (`gpuMs` de `11,8` a `36,8 ms`, `p99` até `54,8 ms`), e o `balanced` caía até `52 FPS`. Causas corrigidas **sem perder qualidade visual** (re-medido com **`MSAA 4×` / `2×` real restaurado**, sem `FXAA`):

1. **Pós-processamento (`world-look.view.ts`):** mantido **`MSAA 4×`** (`ultra`) e **`MSAA 2×`** (`balanced`) reais com `fxaaEnabled: false`. A medição provou que o gargalo **não** era o `MSAA` na GPU dedicada — com as sombras sob demanda e os shaders otimizados, `MSAA 4×` real bateu `5,32 ms` no `pitch_low_horizon` (mais rápido que o passe fullscreen `FXAA`, que ficava em `9,32 ms`, e sem perda de nitidez).
2. **Sombras sob demanda (`world-shadows.view.ts`):** `shadowMap.refreshRate` trocado de `2` (que gerava dente-de-serra mesmo com a câmera só girando) para `RenderTargetTexture.REFRESHRATE_RENDER_ONCE`, re-renderizando via `resetRefreshCounter()` apenas quando o sol/atores se movem (`>= 0,25 m`, com intervalo mínimo de `REFRESH_RATE[tier]` quadros em movimento) ou quando casters mudam (`cast`/`remove`/`castTree`).
3. **Shaders de grama, folhagem e terreno:** `WITH_ACTORS` removido dos anéis `far`/`horizon` e _early break_ em `r <= 0.0` no loop de `grassActors`; `pow(h, 0.9)` → `h` em `grassFragment`; `if (wind.y > 0.0001)` e fast-path de distância antes de `sightKeep()` em `world-foliage-shaders.data.json`; leitura única com mip bias (`terrainCalm * __CALM_MIP__`) e `terrainCarpetColor(...)` condicionado a `terrainCarpetMix > 0.004` em `world-terrain-splat-shaders.data.json`.
4. **Acesso ao `PerfHUD` sem cobrir `Voo livre` (`world-session-controls.component.*` + `world-perf-hud.component.scss`):** botão **`FPS`** (com estado ativo dourado e `aria-pressed`) adicionado ao lado de _Minimizar_, _Tela cheia_ e _Sair_ em `/mundo/explorar`, e `PerfHUD` ancorado no canto superior direito no desktop com fundo sólido `--game-surface-solid` (zero sobreposição com `Vitais` ou `Voo livre`, legível também no mobile).

| Tier (`1920×1080`, 11 ângulos · Intel Arc B580) |   FPS (antes → depois)    | `gpuMs` faixa (antes → depois) | `p99` máx (antes → depois) | Quadros `>33 ms` / `>50 ms` |
| :---------------------------------------------- | :-----------------------: | :----------------------------: | :------------------------: | :-------------------------: |
| **`ultra` (`MSAA 4×` real)**                    | 38,1–75,3 → **74,8–75,1** |  11,8–36,8 → **3,73–9,08 ms**  |     54,8 → **22,6 ms**     |       74/6 → **0/0**        |
| **`balanced` (`MSAA 2×` real)**                 | 52,0–75,3 → **74,8–75,2** |  2,3–13,3 → **3,69–9,27 ms**   |     46,7 → **17,7 ms**     |       16/0 → **0/0**        |
| **`lite`**                                      | 74,9–75,3 → **74,9–75,3** |   3,7–5,5 → **3,02–5,27 ms**   |     16,2 → **15,7 ms**     |        0/0 → **0/0**        |

### 7.6. Visão planetária (`10 km`), curvatura esférica e horizonte limpo (`MEL-59`, 2026-12-21)

- **Alcance planetário nos 3 tiers (`world-view-profile.model.ts`):** adicionado `MACRO_LEVEL` (`tileChunks: 48`, múltiplo exato de `16` e `4` para evitar frestas; `cells: 12` no `lite`, `24` no `balanced`/`ultra`; `radiusTiles: 2`), garantindo alcance mínimo de **`5,76 km`** (borda externa **`7,2 km`**, `cameraMaxZ = 9.216 m`, `skyDomeDiameterM ≈ 16,96 km`).
- **Impostores calibrados até a borda (`world-horizon-forest.*`):** bandas `WIDE_SAMPLES: 28` (`scale 1,55–2,30`) e `MACRO_SAMPLES: 20` (`scale 2,8–4,4`) eliminando a queda de densidade (`13×`/`107×`), cor solar natural (`crown: 0,76–1,08`, `vec3(0.96, 0.98, 0.91)`), `INNER_FADE_OFFSET_M: 0`, `planetCurve` no _vertex shader_ e _crossfade_ suave complementar em `focusPos.xz` (sem _pop_ binário `roll > fade`, sincronizado com `NatureRevealPlugin` nos troncos PBR e `covenantFoliage` nas copas).
- **Zero neblina artificial (`world-atmosphere.model.ts` + `world-look.view.ts`):** `HORIZON_FOG_SHARE: 0` e `REVEAL_FOG_SHARE: 0` desativam `scene.fogMode` (`Scene.FOGMODE_NONE`) por completo; névoa atmosférica opcional por bioma/altitude/clima permanece para `MEL-60`. **Atualização 2026-12-22:** a perspectiva aérea voltou sempre ligada, por altitude, em [`world-aerial-haze.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-aerial-haze.model.ts) ([doc 37](37-vista-de-longe-e-relevo.md) §4).
- **Grama viva em voo alto (`world-ground-cover.model.ts` + `world-grass-shaders.data.json` + `world-terrain-splat*`):** `calm` reduzido (`0,42` → `0,16` em `80–240 m`), `edgeBlend` (`0,85` → `0,45`), anéis `far`/`horizon` expandidos (`ultra: 185/360 m`, `balanced: 140/260 m`, `lite: 70/120 m`) e `terrainCarpetColor` com variação multi-escala (`widePatch` + `clump` girado).
- **Curvatura visual compartilhada & `minZ` adaptativo (`world-curvature.model.ts`):** $\Delta y = -\frac{dx^2 + dz^2}{2R}$ (`R = 60 km`: ~`3 mm` a `20 m`, ~`208 m` a `5 km`) aplicada apenas no _vertex shader_ a partir de `camera.globalPosition.xz` (física Havok e `wrapPosition` seguem planos) em terreno (`TerrainSplatPlugin` com `vTerrainFlatPos` sem deslize triplanar), água subdividida (`48/64/80` em `world-terrain.mesh.ts`), impostores, folhagem, grama, praça, troncos/rochas PBR e avatares locais/remotos. `BoundingInfo` expandido verticalmente (`curvaturePadM`) contra _frustum culling_ falso e `adaptiveCameraMinZ` (`0,35–32 m`, limitado a `0,25 × radius` para nunca cortar o avatar).

| Cenário (`MEL-59`, Intel Arc B580, `1440×900` / `375×812`) |   FPS / `p99`    |  GPU ms   | Draw calls | Triângulos  | `farTiles` | Erros / Overflow |
| :--------------------------------------------------------- | :--------------: | :-------: | :--------: | :---------: | :--------: | :--------------: |
| `ultra` · praça (chão)                                     |    82 / 67,2*    |   3,50    |    271     |   11,21 M   |     88     |  `0` / `false`   |
| `ultra` · voo livre `364 m` (planeta inteiro)              | **74,1 / 14,8**  | **0,63**  |   **72**   | **66,6 k**  |  **143**   |  `0` / `false`   |
| `ultra` · floresta densa `x=74, z=3154` (`43 m`)           | **64,1 / 25,1**  | **14,47** |  **379**   | **27,48 M** |  **147**   |  `0` / `false`   |
| `balanced` · praça `1440×900`                              |   77,5 / 30,5    |   6,43    |    268     |   6,46 M    |     96     |  `0` / `false`   |
| `balanced` · mobile `375×812`                              |   76,3 / 24,6    |   6,37    |    178     |   5,34 M    |     97     |  `0` / `false`   |
| `ultra` · `-187, 148`, `112 m` horizonte (v2, sem névoa)   | **70,9 / 65,9*** | **2,76**  |  **186**   | **2,84 M**  |  **146**   |  `0` / `false`   |
| `ultra` · `-187, 148`, `112 m` oposto (v2, sem névoa)      | **62,1 / 64,3*** | **7,60**  |  **202**   | **1,75 M**  |  **146**   |  `0` / `false`   |
| `lite` · praça `1440×900`                                  |       n/d        |    n/d    |    198     |   2,27 M    |     59     |  `0` / `false`   |

_(\*Pico inicial de carga de `81` chunks/`88` tiles logo após abrir a página; em voo contínuo `>33 ms = 0`, `>50 ms = 0`, `Long Tasks = 0`.)_

> **Próximas frentes (`MEL-60`, `MEL-61`, `MEL-28`):** sol, nuvens estilizadas leves, névoa atmosférica real por bioma/altitude e água dinâmica acompanhando a curvatura (`MEL-60`); zoom óptico (binóculos / _Olhos de Águia_) com streaming/LOD direcional e alcance de quilômetros (`MEL-61`); além de `WebGPUEngine` com _compute culling_ e texturas `.ktx2` (`MEL-28`).
>
> **Observação para o próximo ciclo:** o `balanced` ainda estima `301,1 MB` de texturas (praticamente igual aos `299,8 MB` do `ultra`) porque `world-scenery-detail.data.json` carrega `-ultra.glb`, `-lite.glb` e `-far.glb` ao mesmo tempo (`perto: "ultra"`). Reduzir `perto` no `balanced` depende de validação visual (`Regra Zero`). Além disso, vale recalibrar `world-perf-baseline.json` em uma corrida dedicada (`--mode=standard --update-baseline`) sem carga de fundo.

### 7.7. Otimizações sem perdas de CPU, GPU, memória e _draw calls_ (2026-12-21)

Pacote estritamente **sem redução visual** (mesma geometria, texturas, sombras, `MSAA 4×`/`2×`, alcance planetário de `10 km` e densidade de vegetação), aplicado para ampliar a folga de quadro visando gráficos e efeitos futuros:

1. **Shaders GPU matematicamente equivalentes (`world-terrain-splat-shaders.data.json`, `world-foliage-shaders.data.json`, `world-grass-shaders.data.json`, `world-horizon-forest.data.json`):** `pow(x, 4.0)`/`pow(x, 2.5)`/`pow(x, 2.0)` substituídos por multiplicações/raiz direta (eliminando `exp2`/`log2` SFU por pixel); inverso `invTile` pré-calculado em vez de divisões repetidas; soma `terrainRaw` reutilizando `terrainRest` e skip de grupos `vec4` zerados no Top-4 (sem `for` sobre arrays indexados `topLayers[slot]`); `camDistSq` evitando `sqrt()` fora do cone de visão da folhagem; descarte de `sqrt()`/`exp()`/`mix()` quando `fogDensity == 0`; `ndl` único reutilizado em `grassFragment` com ramificação `if (vHead >= 0.5)` (pulando pétalas na grama pura) e `if (calm > 0.0 || edgeMix > 0.0)` (pulando 3 `sin()` perto da câmera); _fast-path_ de calmaria em `grassDisplacement` quando `windBend == 0`.
2. **Zero uploads redundantes de uniforms e `material.freeze()` (`world-wind.model.ts`, `world-grass.material.ts`, `world-foliage.material.ts`, `world-horizon-forest.view.ts`, `world-terrain-splat.material.ts`, `world-nature-reveal.plugin.ts`, `world-curvature.model.ts`):** `CameraUniformCache`/`diffCameraUniforms` compartilhados com dirty-check por cena (`eye`, `focus`, `planetCurve`, `fog`, `windVersion`, `actorsVersion`); remoção de `setFloat('time')` em materiais que não usam `time` e de `setArray4('grassActors')` em anéis `far`/`horizon` sem `WITH_ACTORS`; guarda `useUbo` evitando reenviar `terrainTilesA..D`/`carpet`/`planetCurve`/`natureReveal` inalterados por submalha; `material.freeze()` nos `ShaderMaterial`s de defines fixos (`grass`, `foliage`, `impostors`, `shafts`).
3. **Loop de quadro sem alocações, índice de regiões e cena estática (`world-map-layout.ts`, `world-frame-step.ts`, `chibi-character.controller.ts`, `world-shadows.view.ts`, `world-plaza.view.ts`, `world-terrain.mesh.ts`, `world-scenery-batcher.view.ts`, `world-scenery-region-index.util.ts`, `world-nature-kit.view.ts`, `world-scenery.view.ts`):** `wrapPositionInto`/`nearestImageInto` em `@covenant/shared` e mutação direta de `scratchFrame`/`MutableRemoteSlot`; `scaleToRef` e laço sem `.filter()` em sombras; `freezeWorldMatrix()` + `doNotSyncBoundingInfo` na praça; guarda `lastX`/`lastZ` em `water.follow`; templates ocultos com `setEnabled(false)`; índice `regionChunks` (`O(chunks da região)`) em vez de varrer todos os chunks carregados a cada reconstrução e guarda de orçamento `budgetMs` no `flush`.
4. **Workers, setores `4×4` e zero _boxing_ (`world-float-buffer.util.ts`, `world-grass-batch.model.ts`, `world-scenery.view.ts`, `world-horizon-forest.model.ts`, `world-grass-field.{state,view}.ts`, `world-grass-sectors.view.ts`, `world-terrain-surface.model.ts`):** `GrowableFloat32` compartilhado eliminando arrays `number[]` e devolvendo buffers de tamanho exato para `Transferable`/GPU; `tileSampleGrid` em `Float32Array` sem tuplas em `at`/`peak`; `cellCover` sem `.filter`/`.map`/`.reduce`/`Object.fromEntries`; `surfacePatchNoise` calculado uma vez por vértice; `readyHead` `O(1)` na fila de grama e cópia indexada em `splitFlowersBySpecies` (sem `.subarray()` por flor); setores `far`/`horizon` agrupados em `4×4` tiles, `dirtyLayers` reconstruindo apenas camadas modificadas e teto `DIRTY_BUDGET_MS: 2`.

| Perfil (`perf:world --mode=quick`, Intel Arc B580) |   FPS méd. (antes → depois)    | `cpu.totalMs` (antes → depois) | `gpuSubmitMs` (antes → depois) |  `gpuMs` (antes → depois)   |         `p99` ms (antes → depois)         |  Draw calls / `sceneObjects`  |  Heap JS (MB)   |
| :------------------------------------------------- | :----------------------------: | :----------------------------: | :----------------------------: | :-------------------------: | :---------------------------------------: | :---------------------------: | :-------------: |
| **P2** (`balanced`, CPU 2×, 1080p)                 | 28,6 → **40,5** (`72,5` atual) |   23,6 → **13,1** (`−44,5%`)   |   10,5 → **6,9** (`−34,3%`)    | 19,62 → **8,85** (`−54,9%`) |    78,7 → **50,2** (`>50ms`: `59 → 7`)    |   `255 → 246` / `880 → 791`   | `251,8 → 212,0` |
| **P3** (`ultra`, CPU 1×, 1080p)                    | 65,2 → **70,7** (`82,0` atual) |   11,5 → **6,6** (`−42,6%`)    |    4,7 → **2,8** (`−40,4%`)    |       8,65 → **8,75**       |       31,9 → **27,1** (`0` >50 ms)        | `296 → 268` / `1.181 → 1.025` | `466,2 → 448,5` |
| **P4** (`ultra`, CPU 1×, 1440p)                    | 60,6 → **73,9** (`76,9` atual) |   14,6 → **5,3** (`−63,7%`)    |    5,7 → **2,1** (`−63,2%`)    |       9,31 → **8,76**       | 36,9 → **21,2** (`0` >33 ms / `0` >50 ms) | `301 → 262` / `1.163 → 1.016` | `482,2 → 431,6` |

- _Nota (`P1`/`M1` em `--mode=quick` de 15 s):_ com `fpsCurrent` já acima das metas (`P1`: `38,8 FPS`, `gpuMs 7,76 ms`, `181` draws; `M1`: `54,3 FPS`, `gpuMs 10,8 ms`, `188` draws), os médias baixas do modo curto vêm do aquecimento inicial dos `10 km` de tiles sob throttling `3×`/`4×`. Próximo salto estrutural sem perda visual: **`MEL-28`** (`WebGPUEngine` + shaders WGSL + _compute culling_ + texturas `.ktx2` reduzindo `~69 MiB` de VRAM crua).

### 7.8. WebGPU WGSL nativo, liberação de RAM CPU e infra `.ktx2` (`MEL-28` · 2026-12-26)

Primeira entrega da direção GPU-first na Web ([`ADR-0001`](adr/0001-arquitetura-web-alto-desempenho.md)): removido o `ForceGLSL` global de [`world-engine-backend.ts`](../apps/web/src/app/features/world-sandbox/services/world-engine-backend.ts), migrados os 5 plugins (`AtmosphereFogPlugin`, `PlanetCurvaturePlugin`, `NatureRevealPlugin`, `PlantBendPlugin`, `PlantCardAlphaPlugin`) + `world-sky-stars.view.ts` para **WGSL nativo** (mantendo `new StandardMaterial(..., true)` apenas no terreno por `sampler2DArray`), liberadas cópias CPU pós-upload (`clearCachedData()` em estrelas, água radial, praça, cartazes e no kit após `prepareSceneryFootprints`), trocada a decodificação do terreno para 1 `ImageBitmap` por vez (`world-terrain-texture-array.ts`) e auto-hospedado o transcoder `@babylonjs/ktx2decoder@9.38.0` em `/assets/ktx2/`.

Comparação real no Chromium (Intel Arc B580, `2026-12-25T15:00:00Z`, `1440×900`, `ultra` auto-detectado, mesmos **`396` draws**, **`20.230.481` triângulos** e **`168` tiles** de horizonte `longe 4:77/12/12 16:45/13/13 48:21/8/8 576:25/25/25`):

| Métrica                           |  `WebGL2` (`ANGLE D3D11`)   | `WebGPU` (`xe-2hpg`, WGSL nativo) |               Variação                |
| :-------------------------------- | :-------------------------: | :-------------------------------: | :-----------------------------------: |
| FPS atual pós-carga               |           `51,0`            |            **`71,9`**             |             **`+41,0%`**              |
| Tempo GPU (`gpuMs`)               | `19,19 ms` (`Gargalo: GPU`) |  **`7,39 ms`** (`Gargalo: CPU`)   |          **`−61,5%` (2,6×)**          |
| CPU principal                     |         `18,84 ms`          |          **`17,37 ms`**           |              **`−7,8%`**              |
| `p95` / `p99` acumulado           |      `25,2 / 64,7 ms`       |         `23,2 / 201,3 ms`         | `p95` melhor; `p99` maior no arranque |
| Quadros `>33 ms` / `>50 ms`       |          `25 / 13`          |           **`12 / 11`**           |          **`−52%` / `−15%`**          |
| Heap JS                           |         `886,7 MB`          |          **`739,1 MB`**           |      **`−147,6 MB` (`−16,6%`)**       |
| VRAM est. geometria               |         `360,4 MB`          |          **`312,4 MB`**           |       **`−48,0 MB` (`−13,3%`)**       |
| Erros JS / WGSL / rede / overflow |    `0 / n/a / 0 / false`    |      **`0 / 0 / 0 / false`**      |        Idêntico pixel a pixel         |

- **Mobile (`375×812`, `?motor=webgpu`, pré-medida):** `WebGPU · xe-2hpg` ativo, `40,5 FPS`, **`4,96 ms` GPU**, `259` draws, `13,17 M` tris, `0` erros JS/WGSL e `overflowX: false`.
- **Decisão sobre `WEBGPU_BY_DEFAULT`:** inicialmente mantido em `false` no primeiro PR porque o `p99` acumulado do arranque (`201,3 ms` vs `64,7 ms`) e o `pior 5s` (`1175,9 ms` vs `820,1 ms`) sofriam com a conversão inicial `glslang`→`twgsl`; em seguida ativado como **`true` por padrão** (`babylon-backend.util.ts`), com **fallback automático e timeouts** para WebGL2 tanto em `/mundo/explorar` quanto no Estúdio `/personagem`, cache singleton dos conversores GLSL→WGSL por aba, `?motor=webgl2` para testes A/B e navegadores automatizados (`webdriver`) mantidos em WebGL2 para estabilidade do CI/SwiftShader.
- **Status da Parte 2 (`MEL-28` · 2026-12-27):** concluída a conversão offline para `.ktx2` (`UASTC` + `Zstd 18` + mipmaps) via [`scripts/convert-assets-ktx2.mjs`](../scripts/convert-assets-ktx2.mjs) nas `13` texturas do terreno (`10,40 MB`), `5` atlas `textures/env/` (`4,26 MB`), `cartazes-plantas.ktx2` (`0,41 MB`) e `264` GLBs `models/env/` (`118,98 MB`, `KHR_texture_basisu` + `Draco`), com `RawTexture2DArray` comprimido nativo em WebGPU/WebGL2. Leitura real em `WebGPU · xe-2hpg` (`1440×900`, `ultra`): **`VRAM est. 184,8 tex MB`** (queda de **~67%** frente aos `558,7 MB` anteriores), `0` erros de validação WebGPU.

---

## 8. Orçamentos para crescer: gráficos melhores, mais jogadores, magias e monstros

Resolver as travadas é o primeiro passo; o segundo é **reservar espaço** no tempo de cada quadro e na memória para o conteúdo que vem. Sem orçamento, cada novo sistema rouba um pouco até o jogo voltar a travar.

### 8.1. Orçamento de tempo por quadro (thread principal, alvo 60 FPS = 16,7 ms)

| Fatia                                       | P3/P4 (`ultra`) | P2 (`balanced`) | P1 (`lite`) |
| :------------------------------------------ | :-------------: | :-------------: | :---------: |
| Desenho (envio para a GPU, culling)         |      3 ms       |      4 ms       |    5 ms     |
| Física (Havok)                              |      1 ms       |     1,5 ms      |    2 ms     |
| Mundo (receber pedaços prontos dos workers) |      1 ms       |      1 ms       |   1,5 ms    |
| Jogadores remotos e rede                    |      1 ms       |      1 ms       |   1,5 ms    |
| Monstros, IA, magias e efeitos (futuro)     |      2 ms       |      2 ms       |    2 ms     |
| HUD e input                                 |      1 ms       |      1 ms       |    1 ms     |
| **Folga** (picos, GC, navegador)            |   **7,7 ms**    |   **6,2 ms**    | **3,7 ms**  |

No P1 o alvo é 30 FPS (33 ms), então a soma acima cabe com folga maior. O medidor (§6.1) mostra cada fatia ao vivo; uma fatia que estoura vira bug.

### 8.2. Capacidade alvo por tier (a confirmar com medição)

| Conteúdo                                 | `ultra`                   | `balanced`                | `lite`                    |
| :--------------------------------------- | :------------------------ | :------------------------ | :------------------------ |
| Jogadores visíveis com animação completa | 100                       | 50                        | 20 (o resto simplificado) |
| Monstros ativos perto do jogador         | 60                        | 30                        | 15                        |
| Magias e partículas simultâneas          | 4.000 partículas          | 1.500 partículas          | 500 partículas            |
| Alcance do horizonte                     | ~5,76 km (planeta ~10 km) | ~5,76 km (planeta ~10 km) | ~5,76 km (malha leve)     |
| Texturas de terreno                      | 2048 px por camada        | 1024 px                   | 512 px                    |
| Memória de texturas na GPU               | ≤ 1,5 GB                  | ≤ 600 MB                  | ≤ 250 MB                  |

**Como o plano abre esse espaço:** a geração do mundo sai da thread principal (Fase 3) e libera a maior parte do tempo hoje gasto nela; o desenho em lote (Fase 4) reduz o custo de cada árvore, monstro ou jogador a quase nada; a qualidade adaptativa (Fase 5) deixa o PC forte usar a sobra em texturas maiores, mais densidade e horizonte mais longe, sem prejudicar o PC fraco. Monstros e magias devem nascer já com _instancing_, partículas na GPU e níveis de detalhe (LOD) por distância, e cada sistema novo entra com sua fatia do orçamento acima.
