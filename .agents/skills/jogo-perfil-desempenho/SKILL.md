---
name: jogo-perfil-desempenho
description: Use para investigar desempenho do jogo (FPS e frame time no Babylon, memória, carga de assets, tráfego do mundo em tempo real, latência da API) contra os orçamentos do projeto, gerando gargalos e otimizações em ordem.
---

# Perfil de Desempenho

Adaptado do Claude Code Game Studios (MIT). Pode usar o agente `analista-de-desempenho`.

## 0. Dados e orçamentos
Os orçamentos vivem em `docs/11-performance-hardware-gates-e-mobile.md` (perfis `ULTRA`/`BALANCED`/`LITE`, metas mobile). Sem medição real, o veredito é **NÃO AVALIADO**: não invente folga nem milissegundos. Diga se o resultado veio de medição ou de leitura de código.

## 1. Escopo
Cena 3D (`/mundo/explorar`, `/personagem`), boot do web, rede do mundo (`/ws/world-sync`), endpoint da API, consulta Prisma ou consumidor Kafka.

## 2. Como medir
- Web: Playwright com Chromium (`/opt/pw-browsers/chromium` na nuvem), `scene.getEngine().getFps()`, `SceneInstrumentation` do Babylon, contagem de draw calls, `performance.measureUserAgentSpecificMemory` quando houver, tamanho dos `.glb` e texturas. Teste 1440×900 e 375×812.
- Rede: tamanho e frequência das mensagens de presença por jogador; fan-out por instância.
- API: tempo por rota (telemetria OTel), `EXPLAIN` nas queries, N+1, `take` presente.

## 3. Leitura de código (suspeitos comuns)
Alocação por frame em `onBeforeRenderObservable`, materiais e meshes não compartilhados (falta de instancing/thin instances), sombras e pós-processo no perfil LITE, física em corpos demais, assets sem Draco, mensagens WS sem throttle, broadcast para quem está longe.

## 4. Relatório
```markdown
## Perfil de Desempenho: <escopo>
### Orçamentos (meta | medido | fonte)
### Gargalos (local | custo medido | causa)
### Otimizações em ordem (ganho esperado | esforço | risco)
### Ganhos rápidos (< 1h)
### Precisa investigar
### Veredito: DENTRO / FORA DO ORÇAMENTO / NÃO AVALIADO
```
Otimização nunca simplifica visual existente sem aprovação (Regra Zero de UI). Meça antes e depois.
