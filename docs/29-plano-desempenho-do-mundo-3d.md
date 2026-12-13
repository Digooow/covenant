# 29 — Plano de Desempenho do Mundo 3D (`/mundo/explorar`)

> **Itens da fila:** [`MEL-27`](00-fila-prioritaria-melhorias.md) (laboratório de medição e perfis de hardware — **concluído em 2026-12-13**) e [`MEL-26`](00-fila-prioritaria-melhorias.md) (correções de desempenho, P0 no topo junto com o MEL-15).
> **Origem:** em 2026-12-08 o responsável relatou "travadinhas" no mundo mesmo num PC forte (32 GB de RAM, placa de vídeo dedicada de ponta), depois das entregas de relevo, texturas, biomas e horizonte sem névoa. Este documento registra a investigação, as medições e o plano para o jogo rodar liso e aproveitar o hardware de quem joga, do PC fraco ao forte.
> **Complementa:** [doc 11](11-performance-hardware-gates-e-mobile.md) (tiers de hardware, orçamentos e gates) e [doc 03](03-motores-graficos-phaser-e-threejs.md) (Babylon.js 9 + Havok).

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

### 2.2. Causas, da mais provável para a menos provável

1. **Geração do terreno perto, síncrona e acima do orçamento (causa principal).** [`world-chunk-streamer.ts`](../apps/web/src/app/features/world-sandbox/services/world-chunk-streamer.ts) monta até `BUILDS_PER_FRAME = 2` pedaços no mesmo quadro, na thread principal. Cada vértice chama `sampleSurfaceHeight` **5 vezes** (1 altura + 4 amostras extras para a inclinação) e ainda calcula os pesos de bioma e de textura: são ~9 mil amostras de relevo por pedaço. Um pedaço tem ~69 × 60 m; correndo a 7,6 m/s, o jogador entra num pedaço novo a cada **~8 s**, e uma fileira inteira (5 pedaços) é montada em 3 quadros seguidos, com 80 a 240 ms de trava.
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

| Fase  | Entrega                                                                                                                                                                                                                                                                                                                                                |    Esforço    | Resultado esperado                                                       |
| :---: | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-----------: | :----------------------------------------------------------------------- |
| **0** | **Laboratório de desempenho (§6 e §7) — Concluído (`MEL-27`, 2026-12-13).** Medidor interno `PerfHUD` (`Ctrl+Shift+P`), marcas de `performance` em montagem de pedaço, bloco do horizonte e colisor, roteiro Playwright `npm run perf:world`, RUM por perfil no `/admin` e execução nos perfis P1 a P4 + M1 com linha de base registrada em §7.2 e [`world-perf-baseline.json`](perf/world-perf-baseline.json). | 1,5 a 2 dias | Números de referência por perfil, antes e depois de cada fase. |
| **1** | **Orçamento por quadro.** Trocar `BUILDS_PER_FRAME` por um teto em milissegundos (ex.: 4 ms), montar primeiro os pedaços na direção do movimento, refazer **um** bloco do horizonte por quadro e mantê-lo visível até o novo ficar pronto. Pedir `high-performance` também no tier `balanced` em desktop.                                              | algumas horas | Travas menores e espalhadas; ainda há picos de 1 pedaço.                 |
| **2** | **Gerar mais barato.** Calcular a inclinação a partir dos vizinhos da própria grade (com uma borda extra), em vez de 4 amostras por vértice; reaproveitar pesos de bioma por vértice; montar direto em `Float32Array`/`Uint32Array`. Meta: pedaço perto ≤ 25 ms no servidor de medição (hoje ~120 ms).                                                 |  0,5 a 1 dia  | ~5× menos trabalho; menos lixo para o GC.                                |
| **3** | **Usar os outros núcleos.** Pool de Web Workers (`min(hardwareConcurrency − 1, 4)`) rodando as funções puras de terreno, horizonte e cenário; a thread principal só recebe os buffers prontos e cria a malha. Trocar o colisor de malha por `HEIGHTFIELD` do Havok (mais barato) e criá-lo fora do quadro crítico. Sem `SharedArrayBuffer` nesta fase. |  1 a 2 dias   | Thread principal ≤ 2 ms por pedaço; o jogo passa a usar vários núcleos.  |
| **4** | **Desenhar em lote.** Vegetação com _thin instances_ por pedaço e por tipo (um buffer de matrizes em vez de milhares de objetos), sombra só para objetos perto do jogador, `freezeActiveMeshes`/`alwaysSelectAsActiveMesh` onde couber. Contar _draw calls_ no medidor.                                                                                |  0,5 a 1 dia  | Menos custo fixo por quadro; folga para mais densidade no Ultra.         |
| **5** | **Qualidade adaptativa no mundo.** Ligar no mundo o _FpsWatchdog_ que já existe no Estúdio (rebaixa o tier se o FPS cair) e permitir subir de novo; escala de resolução dinâmica; tabela de botões por tier (alcance do horizonte, densidade de grama, mapa de sombras, DPR). No Ultra, gastar a sobra do PC forte em alcance e densidade maiores.     |  0,5 a 1 dia  | PC fraco fica fluido; PC forte fica mais bonito.                         |
| **6** | **Só se necessário: GPU moderna e render fora da thread.** Protótipo com `WebGPUEngine` (WebGL2 como reserva) e/ou Babylon + Havok em worker com `OffscreenCanvas`. Decidir com os números das fases anteriores.                                                                                                                                       |  3 a 5 dias   | Ganho extra de CPU; necessário só se as metas ainda não forem atingidas. |
| **7** | **Só se o navegador for limite comprovado:** cliente Electron.                                                                                                                                                                                                                                                                                         |   a estimar   | Ver §4.1.                                                                |

Ordem recomendada: 0 → 1 → 2 (resolvem a maior parte rápido) → 3 (correção definitiva) → 4 → 5. Cada fase é um PR pequeno, com specs, comparação visual antes × depois (Regra Zero de UI) e as medições da Fase 0 antes e depois.

---

## 6. Sistema de medição do uso do PC

O objetivo é responder com números, em qualquer máquina: o jogo está liso? Onde está o gargalo (CPU, GPU, memória ou rede)? Quanta folga sobra para mais conteúdo? São três peças.

### 6.1. Medidor interno no jogo (`PerfHUD` do mundo)

Implementa no mundo o painel previsto no [doc 11 §5](11-performance-hardware-gates-e-mobile.md#5-telemetria-real-rum-e-painel-interno-de-diagnóstico-perfhud):

- Abre com `Ctrl+Shift+P` (ou opção "Diagnóstico" no menu do HUD); fica desligado por padrão.
- **Quadros:** FPS atual e médio, tempo de quadro (média, p95, p99, pior dos últimos 5 s) e quantidade de quadros acima de 33 ms e de 50 ms.
- **CPU:** tempo da thread principal por quadro, separado em física, lógica do jogo, montagem de terreno/cenário e envio para a GPU (marcas de `performance`); tempo ocupado de cada Web Worker (a partir da Fase 3); Long Tasks no último minuto; estado de pressão da CPU pela Compute Pressure API onde existir (Chrome/Edge).
- **GPU:** tempo de GPU por quadro (`EngineInstrumentation.gpuFrameTimeCounter`, via extensão de timer do WebGL/WebGPU quando o navegador expõe), `drawCalls`, malhas ativas, triângulos, texturas e nome da placa informado pelo navegador.
- **Memória:** heap JS (`performance.memory` ou `measureUserAgentSpecificMemory` quando disponível), memória estimada de texturas e geometria (somada a partir dos assets carregados) e número de objetos na cena.
- **Mundo e rede:** pedaços carregados, blocos do horizonte, objetos de cenário, jogadores remotos visíveis, mensagens por segundo e latência do socket.
- **Gargalo provável:** indicação simples ("CPU", "GPU" ou "OK") comparando o tempo da thread principal com o tempo de GPU.
- Botão "Copiar relatório" (JSON com perfil, tier, máquina informada e métricas) para colar numa conversa ou issue.
- Segue a arquitetura: os números vêm de uma porta do motor (`engine-ports/`), o store não toca no DOM e o painel é um componente com spec.

**Limite honesto:** a página não consegue ler o uso total de CPU, de RAM do sistema ou a temperatura da placa; o navegador esconde isso por privacidade. O medidor mostra o que o jogo gasta (tempo por quadro e por thread), que é o que importa para achar o gargalo. Para ver o uso total da máquina durante um teste, o roteiro do laboratório (§6.2) grava em paralelo o Gerenciador de Tarefas/`perfmon` no Windows ou o `top` na VM.

### 6.2. Roteiro de medição automatizado

- Script Playwright `npm run perf:world` ([`scripts/perf-world-lab.mjs`](../scripts/perf-world-lab.mjs) + [`scripts/perf-world-lab.model.mjs`](../scripts/perf-world-lab.model.mjs) + [`scripts/perf-world-lab.spec.mjs`](../scripts/perf-world-lab.spec.mjs)) que abre `/mundo/explorar` em modo solo, aplica o tier e throttling de CPU por perfil, abre o `PerfHUD` (`Ctrl+Shift+P`), corre em linha reta, em zigue-zague e fica parado (`--mode=full`: 60 s + 60 s + 20 s; `--mode=standard`: 15 s + 15 s + 5 s; `--mode=quick`: 6 s + 6 s + 3 s), grava o relatório JSON em `.cache/perf-world/latest-report.json` e, com `--trace`, captura o _trace_ do Chrome e screenshots do `PerfHUD`.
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

| Perfil | Tier / Emulação | FPS méd. | p95 / p99 (ms) | Quadros >50 ms (/min) | Long Tasks (/min) | Chunk máx. (ms) | Horizonte (ms) | Draw calls / Triângulos | Heap JS / VRAM est. (MB) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **P1 Fraco** | `lite` · CPU 4× · 1366×768 | 11,6 | 136,3 / 1075,0 | 193 (290,2) | 167 (251,1) | 1168,6 | 409,0 | 161 / 1,11 M | 140,8 / 306,2 |
| **P2 Intermediário** | `balanced` · CPU 2× · 1080p | 23,1 | 56,4 / 542,4 | 76 (122,9) | 63 (101,9) | 374,6 | 511,1 | 509 / 7,77 M | 188,5 / 500,4 |
| **P3 Bom** | `ultra` · CPU 1× · 1080p | 56,1 | 24,5 / 200,8 | 26 (43,7) | 26 (43,7) | 105,7 | 236,8 | 955 / 22,01 M | 339,7 / 813,1 |
| **P4 Topo** | `ultra` · CPU 1× · 1440p | 54,8 | 24,3 / 193,6 | 23 (38,3) | 23 (38,3) | 115,2 | 285,5 | 961 / 22,20 M | 342,6 / 813,2 |
| **M1 Celular médio** | `balanced` · CPU 3× · 390×844 | 13,4 | 101,7 / 795,9 | 179 (283,4) | 171 (270,7) | 428,8 | 728,1 | 490 / 7,05 M | 201,4 / 469,7 |

**Achados confirmados para orientar o `MEL-26`:** mesmo em desktop topo (`P4`), cada troca de pedaço trava a thread principal em `105–115 ms` (e `236–285 ms` no anel distante), gerando ~`38–44` quadros acima de 50 ms por minuto e ~`960` _draw calls_ com `~22 milhões` de triângulos ativos no `ultra`. Nos perfis com CPU limitada (`P1`, `P2`, `M1`), os picos chegam a `375–1169 ms` por chunk, confirmando CPU da thread principal como gargalo nº 1.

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

| Conteúdo                                 | `ultra`            | `balanced`       | `lite`                    |
| :--------------------------------------- | :----------------- | :--------------- | :------------------------ |
| Jogadores visíveis com animação completa | 100                | 50               | 20 (o resto simplificado) |
| Monstros ativos perto do jogador         | 60                 | 30               | 15                        |
| Magias e partículas simultâneas          | 4.000 partículas   | 1.500 partículas | 500 partículas            |
| Alcance do horizonte                     | ~2,9 km (ou mais)  | ~1,9 km          | ~480 m                    |
| Texturas de terreno                      | 2048 px por camada | 1024 px          | 512 px                    |
| Memória de texturas na GPU               | ≤ 1,5 GB           | ≤ 600 MB         | ≤ 250 MB                  |

**Como o plano abre esse espaço:** a geração do mundo sai da thread principal (Fase 3) e libera a maior parte do tempo hoje gasto nela; o desenho em lote (Fase 4) reduz o custo de cada árvore, monstro ou jogador a quase nada; a qualidade adaptativa (Fase 5) deixa o PC forte usar a sobra em texturas maiores, mais densidade e horizonte mais longe, sem prejudicar o PC fraco. Monstros e magias devem nascer já com _instancing_, partículas na GPU e níveis de detalhe (LOD) por distância, e cada sistema novo entra com sua fatia do orçamento acima.
