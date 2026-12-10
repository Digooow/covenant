---
trigger: model_decision
description: Aplique antes de gerar, otimizar ou integrar qualquer asset do mundo aberto (texturas de chão, árvores, plantas, rochas, props e construções), inclusive com IA de modelos 3D ou de imagem.
---

# Pipeline de assets do mundo

Fonte de verdade: [docs/30-guia-de-estilo-do-mundo.md](../../docs/30-guia-de-estilo-do-mundo.md) (direção "Pintado com Relevo", aprovada em 2026-12-10).

- **Créditos:** nunca gaste créditos de geração, texturização ou remalha sem o OK escrito do responsável para aquele lote (o que, ferramenta/modelo, quantidade, custo estimado).
- **Prévia:** toda peça tem prévia visual 2D aprovada pelo responsável antes de qualquer gasto (preferir o app do Gemini dele, sem custo; fal só com pedido explícito).
- **Tripo:** P1.0 (35 créditos) para tudo que é rígido; P2.0 só para o que dobra; número de gerações sempre 1; nunca Textura 8K; um objeto isolado por geração, fundo branco, sem base de terra. O Tripo não faz chão.
- **Variação:** milhares de plantas saem de poucos modelos base + tint, escala, rotação e vento por instância (`ThinInstances`), num raio por perfil (50 / 35 / 20 m).
- **Estilo:** forma estilizada e legível, cor pintada à mão, relevo leve; paleta ATLAS por bioma; sem contorno em props de cenário.
- **Orçamento por perfil:** o asset nasce "pesado" como LOD0 do `ultra` (teto: PC com 16 GB e placa dedicada sem travar) e sai do Blender com LOD1 (`balanced` e celular), LOD2 (`lite`) e impostor nas árvores, desde o primeiro dia (o jogo vai para desktop e celular). Ex.: árvore 6.000 / 2.500 / 1.000; rocha 1.500 / 800 / 300; tufo de flores 1.500 / 600 / 200. Texturas: props 1024² / 512² / 256², terreno e _trim sheets_ 2048² (com KTX2) / 1024² / 512². Tabelas completas no doc 30 §4.
- **Formato:** `.glb` com Draco; texturas `.ktx2` quando o carregamento KTX2 estiver ligado, WebP até lá; cada material em `_cor` + `_nar`.
- **Rochas:** triplanar com as camadas do chão (ignorar a UV da IA). **Props:** Smart UV + bake 1024² (reduzido por perfil). Origem no centro da base.
- **Chão:** duas escalas + ruído macro; hex-tiling fora do padrão.
- **Entrada no jogo:** `blender-asset-qa`, `arte-portao-de-qualidade`, manifesto + `npm run assets:gate`, antes × depois a 1440×900 e 375×812.
